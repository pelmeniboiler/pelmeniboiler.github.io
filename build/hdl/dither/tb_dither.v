// Testbench for pb_dither_bayer8. test.mjs writes the pixels and runs this.
//
// Reads +IN (hex, one pixel a line: {sof, eol, R, G, B} as 26 bits), streams them in with
// random gaps on the way in and random back-pressure on the way out (+SEED;
// +FULL for neither), and writes
// every pixel out to +OUT as {sof, eol, bit} and the colour, one a line. Also checks the
// colour against the bit here, since that needs the theme's colours.
`timescale 1ns/1ps

module tb_dither;
    localparam MAXPIX = 1 << 20;
    localparam [23:0] LIGHT = 24'hF4ECD8;   // any two colours do; these are just distinct
    localparam [23:0] DARK  = 24'h21304A;

    reg clk = 1'b0, rst_n = 1'b0;
    always #5 clk = ~clk;

    reg  [25:0] pix [0:MAXPIX-1];
    reg took;
    integer n, i_in, n_out, fo, seed, bad_rgb, full, cycles;
    reg  [1023:0] in_path, out_path;

    reg  [23:0] s_rgb;
    reg         s_sof, s_eol, s_valid, m_ready;
    wire        s_ready, m_bit, m_sof, m_eol, m_valid;
    wire [23:0] m_rgb;

    pb_dither_bayer8 dut (
        .clk(clk), .rst_n(rst_n),
        .s_rgb(s_rgb), .s_sof(s_sof), .s_eol(s_eol), .s_valid(s_valid), .s_ready(s_ready),
        .col_light(LIGHT), .col_dark(DARK),
        .m_bit(m_bit), .m_rgb(m_rgb), .m_sof(m_sof), .m_eol(m_eol), .m_valid(m_valid),
        .m_ready(m_ready)
    );

    // Present the next pixel, or a gap now and then.
    task drive;
        begin
            if (i_in < n && (full || ($random(seed) & 3) != 0)) begin
                s_valid = 1'b1;
                {s_sof, s_eol, s_rgb} = pix[i_in];
            end else begin
                s_valid = 1'b0;
            end
        end
    endtask

    initial begin
        if (!$value$plusargs("IN=%s", in_path) || !$value$plusargs("OUT=%s", out_path)
            || !$value$plusargs("N=%d", n)) begin
            $display("usage: +IN=file +OUT=file +N=pixels [+SEED=n]");
            $finish;
        end
        if (!$value$plusargs("SEED=%d", seed)) seed = 1;
        full = $test$plusargs("FULL");   // no gaps, no back-pressure: measure throughput
        $readmemh(in_path, pix, 0, n - 1);
        fo = $fopen(out_path, "w");

        i_in = 0; n_out = 0; bad_rgb = 0; cycles = 0;
        s_valid = 1'b0; s_rgb = 24'd0; s_sof = 1'b0; s_eol = 1'b0; m_ready = 1'b0;
        repeat (3) @(posedge clk);
        rst_n = 1'b1;
        @(negedge clk);
        drive;
        m_ready = 1'b1;

        while (n_out < n) begin
            @(posedge clk);
            cycles = cycles + 1;
            // What happened on this edge.
            took = s_valid && s_ready;
            if (took) i_in = i_in + 1;
            if (m_valid && m_ready) begin
                $fdisplay(fo, "%0d%0d%0d %06h", m_sof, m_eol, m_bit, m_rgb);
                if (m_rgb !== (m_bit ? LIGHT : DARK)) bad_rgb = bad_rgb + 1;
                n_out = n_out + 1;
            end
            // Next cycle's inputs. A presented pixel must stay until it is taken.
            @(negedge clk);
            if (!s_valid || took) drive;
            m_ready = full || ($random(seed) % 5) != 0;
        end

        $fclose(fo);
        $display("pixels %0d, colour mismatches %0d, cycles %0d", n_out, bad_rgb, cycles);
        $finish;
    end

    // Give up rather than hang if the stream ever locks.
    initial begin
        #(64'd40 * MAXPIX * 10);
        $display("TIMEOUT");
        $finish;
    end
endmodule
