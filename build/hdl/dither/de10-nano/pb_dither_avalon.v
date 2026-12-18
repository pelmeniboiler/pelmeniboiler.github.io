// pb_dither_avalon: pb_dither_bayer8 behind an Avalon-MM slave, for the DE10-Nano's ARM to
// use over the lightweight HPS-to-FPGA bridge (0xFF200000 on the ARM, plus the base address
// Platform Designer gives it). pb_dither_hw.tcl describes it to Platform Designer.
//
// Registers (32 bits; offsets in bytes):
//   0x00 DATA    write: a pixel in, {sof[25], eol[24], R[23:16], G[15:8], B[7:0]}
//                read:  a pixel out, {valid[31], sof[26], eol[25], bit[24], colour[23:0]};
//                       valid = 0: nothing was ready, and nothing was taken
//   0x04 STATUS  read:  {overflow[31], pixels waiting out[24:16], pixels waiting in[8:0]}
//   0x08 LIGHT   read/write: the theme's light colour (reset: FFFFFF)
//   0x0C DARK    read/write: the theme's dark colour  (reset: 000000)
//   0x10 CTRL    write 1: empty both buffers, restart the block, clear overflow
//   0x14 ID      read:  "PBD1"
//
// Each side holds DEPTH (256) pixels. Keep at most DEPTH pixels written and not yet read,
// and nothing is ever dropped and the bus never waits. A pixel written to a full buffer is
// dropped and sets overflow (rather than stalling the bus, which would hang the ARM).
`timescale 1ns/1ps

module pb_dither_avalon (
    input  wire        clk,
    input  wire        reset,

    input  wire [2:0]  avs_address,
    input  wire        avs_read,
    output reg  [31:0] avs_readdata,
    input  wire        avs_write,
    /* verilator lint_off UNUSEDSIGNAL */   // a pixel uses bits 25:0, the registers fewer
    input  wire [31:0] avs_writedata
    /* verilator lint_on UNUSEDSIGNAL */
);
    localparam AW = 8;
    localparam [31:0] ID = 32'h50424431;   // "PBD1"

    localparam A_DATA = 3'd0, A_STATUS = 3'd1, A_LIGHT = 3'd2, A_DARK = 3'd3,
               A_CTRL = 3'd4, A_ID = 3'd5;

    reg [23:0] light, dark;
    reg        overflow, clear;
    wire       rst_n = !reset;
    wire       core_rst_n = !(reset || clear);   // clear comes from a flip-flop: no glitches

    // ---- In: bus -> buffer -> dither ----
    wire        in_ready, in_q_valid, core_s_ready;
    wire [25:0] in_q;
    wire [AW:0] in_count;
    wire        push = avs_write && avs_address == A_DATA;

    pb_fifo #(.W(26), .AW(AW)) fifo_in (
        .clk(clk), .rst_n(rst_n), .clear(clear),
        .in_data(avs_writedata[25:0]), .in_valid(push), .in_ready(in_ready),
        .out_data(in_q), .out_valid(in_q_valid), .out_ready(core_s_ready),
        .count(in_count)
    );

    // ---- The block ----
    wire        m_bit, m_sof, m_eol, m_valid, out_ready;
    wire [23:0] m_rgb;

    pb_dither_bayer8 core (
        .clk(clk), .rst_n(core_rst_n),
        .s_rgb(in_q[23:0]), .s_sof(in_q[25]), .s_eol(in_q[24]),
        .s_valid(in_q_valid), .s_ready(core_s_ready),
        .col_light(light), .col_dark(dark),
        .m_bit(m_bit), .m_rgb(m_rgb), .m_sof(m_sof), .m_eol(m_eol),
        .m_valid(m_valid), .m_ready(out_ready)
    );

    // ---- Out: dither -> buffer -> bus ----
    wire [26:0] out_q;
    wire        out_q_valid;
    wire [AW:0] out_count;
    wire        pop = avs_read && avs_address == A_DATA && out_q_valid;

    pb_fifo #(.W(27), .AW(AW)) fifo_out (
        .clk(clk), .rst_n(rst_n), .clear(clear),
        .in_data({m_sof, m_eol, m_bit, m_rgb}), .in_valid(m_valid), .in_ready(out_ready),
        .out_data(out_q), .out_valid(out_q_valid), .out_ready(pop),
        .count(out_count)
    );

    // ---- Registers ----
    always @(posedge clk or posedge reset) begin
        if (reset) begin
            light    <= 24'hFFFFFF;
            dark     <= 24'h000000;
            overflow <= 1'b0;
            clear    <= 1'b0;
        end else begin
            clear <= avs_write && avs_address == A_CTRL && avs_writedata[0];
            if (clear) overflow <= 1'b0;
            else if (push && !in_ready) overflow <= 1'b1;
            if (avs_write && avs_address == A_LIGHT) light <= avs_writedata[23:0];
            if (avs_write && avs_address == A_DARK)  dark  <= avs_writedata[23:0];
        end
    end

    // Read latency 1.
    always @(posedge clk) begin
        if (avs_read) begin
            case (avs_address)
                A_DATA:   avs_readdata <= {out_q_valid, 4'd0, out_q_valid ? out_q : 27'd0};
                A_STATUS: avs_readdata <= {overflow, {(14 - AW){1'b0}}, out_count,
                                           {(16 - AW - 1){1'b0}}, in_count};
                A_LIGHT:  avs_readdata <= {8'd0, light};
                A_DARK:   avs_readdata <= {8'd0, dark};
                A_ID:     avs_readdata <= ID;
                default:  avs_readdata <= 32'd0;
            endcase
        end
    end
endmodule
