// pb_dither_bayer8: the site's e-ink dither (ditherLuminance in build/images.mjs) as a
// streaming hardware block. One pixel in, one pixel out, every clock.
//
// The software version, per pixel:
//   lum = 0.2126 R + 0.7152 G + 0.0722 B
//   out = lum > (BAYER8[y&7][x&7] + 0.5) * 4 ? light : dark
//
// Here, in whole numbers only (both sides times 5000; the weights then add up to 5000):
//   1063 R + 3576 G + 361 B  >  20000 B8 + 10000
// That is exact. The JavaScript's floating point differs from it on 18 of the 16.7 million
// colours, each at one threshold only, where the luminance lands exactly on the threshold
// and rounding tips the software to light (see README.md).
//
// The Bayer value costs no table: it is the bits of x^y and y, interleaved and reversed.
//
// Interface: a valid/ready stream (AXI4-Stream style). sof marks a frame's first pixel,
// eol a line's last; together they are all the block needs to know where a pixel is, so
// any width or height works. The two output colours are inputs, so any theme can be wired
// in (the e-ink theme: white and black).
//
// Two pipeline stages: luminance and threshold, then the comparison. The whole pipeline
// stalls when the output is not taken, so it never drops a pixel. Plain Verilog-2005: it
// goes through Icarus, Verilator, Yosys, Quartus (Cyclone V) and OpenLane alike.

`timescale 1ns/1ps

module pb_dither_bayer8 (
    input  wire        clk,
    input  wire        rst_n,

    // Pixels in: {R, G, B}, 8 bits each.
    input  wire [23:0] s_rgb,
    input  wire        s_sof,
    input  wire        s_eol,
    input  wire        s_valid,
    output wire        s_ready,

    // The theme's two colours.
    input  wire [23:0] col_light,
    input  wire [23:0] col_dark,

    // Pixels out: one bit (1 = light), and the theme colour it stands for.
    output reg         m_bit,
    output reg  [23:0] m_rgb,
    output reg         m_sof,
    output reg         m_eol,
    output reg         m_valid,
    input  wire        m_ready
);

    // ---- Where the incoming pixel is (only x mod 8 and y mod 8 matter) ----
    reg  [2:0] x_q, y_q;
    wire [2:0] px = s_sof ? 3'd0 : x_q;
    wire [2:0] py = s_sof ? 3'd0 : y_q;

    // ---- Bayer 8x8 value, 0..63: same table as BAYER8 in build/images.mjs ----
    wire [2:0] a  = px ^ py;
    wire [5:0] b8 = {a[0], py[0], a[1], py[1], a[2], py[2]};

    // ---- Stage 1: luminance x 5000 and threshold x 5000 (both under 2^21) ----
    wire [20:0] sum = 21'd1063 * s_rgb[23:16]
                    + 21'd3576 * s_rgb[15:8]
                    + 21'd361  * s_rgb[7:0];
    wire [20:0] thr = 21'd20000 * b8 + 21'd10000;

    reg  [20:0] s1_sum, s1_thr;
    reg         s1_sof, s1_eol, s1_valid;

    // Pipeline control: a stage moves on when the one after it is empty or moving.
    wire adv2 = !m_valid  || m_ready;
    wire adv1 = !s1_valid || adv2;
    assign s_ready = adv1;
    wire take = s_valid && adv1;

    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) begin
            x_q <= 3'd0;
            y_q <= 3'd0;
        end else if (take) begin
            if (s_eol) begin
                x_q <= 3'd0;
                y_q <= py + 3'd1;
            end else begin
                x_q <= px + 3'd1;
                y_q <= py;
            end
        end
    end

    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) begin
            s1_valid <= 1'b0;
        end else if (adv1) begin
            s1_valid <= s_valid;
        end
    end

    always @(posedge clk) begin
        if (take) begin
            s1_sum <= sum;
            s1_thr <= thr;
            s1_sof <= s_sof;
            s1_eol <= s_eol;
        end
    end

    // ---- Stage 2: compare, and pick the theme colour ----
    wire light = s1_sum > s1_thr;

    always @(posedge clk or negedge rst_n) begin
        if (!rst_n) begin
            m_valid <= 1'b0;
        end else if (adv2) begin
            m_valid <= s1_valid;
        end
    end

    always @(posedge clk) begin
        if (adv2 && s1_valid) begin
            m_bit <= light;
            m_rgb <= light ? col_light : col_dark;
            m_sof <= s1_sof;
            m_eol <= s1_eol;
        end
    end

endmodule
