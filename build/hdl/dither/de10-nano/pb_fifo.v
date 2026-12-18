// pb_fifo: a first-in, first-out buffer with valid/ready on both sides.
// The head is always on out_data (an unregistered read, so Quartus puts it in MLABs on a
// Cyclone V). count is how many words it holds, 0 to 2^AW.
`timescale 1ns/1ps

module pb_fifo #(
    parameter W  = 27,
    parameter AW = 8
) (
    input  wire          clk,
    input  wire          rst_n,
    input  wire          clear,

    input  wire [W-1:0]  in_data,
    input  wire          in_valid,
    output wire          in_ready,

    output wire [W-1:0]  out_data,
    output wire          out_valid,
    input  wire          out_ready,

    output wire [AW:0]   count
);
    reg [W-1:0] mem [0:(1 << AW) - 1];
    reg [AW:0]  wr, rd;

    assign count     = wr - rd;
    assign in_ready  = count != (1 << AW);
    assign out_valid = count != 0;
    assign out_data  = mem[rd[AW-1:0]];

    always @(posedge clk) begin
        if (in_valid && in_ready) mem[wr[AW-1:0]] <= in_data;
    end

    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) begin
            wr <= 0;
            rd <= 0;
        end else if (clear) begin
            wr <= 0;
            rd <= 0;
        end else begin
            if (in_valid && in_ready)   wr <= wr + 1'b1;
            if (out_valid && out_ready) rd <= rd + 1'b1;
        end
    end
endmodule
