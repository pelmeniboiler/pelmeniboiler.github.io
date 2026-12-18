# pb_dither_bayer8: the site's dither, in hardware

`pb_dither_bayer8.v` is `ditherLuminance` from `build/images.mjs` (the e-ink pictures, the blog's
thumbnails, Telstar) as a hardware block: a pixel in and a pixel out every clock, for any picture
size, at video speed. It is the first block of a concept: a box that runs this site with its costly
jobs in chips of their own. It is not part of the site's build.

## How it works

The software asks, per pixel, `0.2126 R + 0.7152 G + 0.0722 B > (BAYER8[y&7][x&7] + 0.5) × 4`.
The block asks the same thing in whole numbers, both sides times 5000:

    1063 R + 3576 G + 361 B  >  20000 × B8 + 10000

- **No table.** The 8×8 Bayer value is the bits of `x^y` and `y`, interleaved and reversed: three
  XOR gates and wiring. `test.mjs` checks it against `BAYER8`.
- **No line buffer.** An ordered dither looks at one pixel at a time, which is why the site uses it
  (it compresses far better than Floyd–Steinberg, `images.mjs` says) and why it is so cheap here.
- **Two stages.** Luminance and threshold, then the comparison. Two clocks from in to out.
- **Any theme.** Its two colours are inputs; out come the bit (1 = light) and the colour.

### Interface

A valid/ready stream (AXI4-Stream style).

| Port | Dir | |
|---|---|---|
| `s_rgb[23:0]` | in | `{R, G, B}` |
| `s_sof` | in | first pixel of a frame |
| `s_eol` | in | last pixel of a line |
| `s_valid`, `s_ready` | in, out | the handshake |
| `col_light`, `col_dark` | in | the theme's two colours |
| `m_bit` | out | 1 = light |
| `m_rgb[23:0]` | out | `col_light` or `col_dark` |
| `m_sof`, `m_eol`, `m_valid` | out | as they went in |
| `m_ready` | in | back-pressure: the whole pipeline waits |

`sof` and `eol` are all it needs to know where a pixel is, so there is no width or height to set.

## Exact, and the 18 colours where JavaScript isn't

The block's arithmetic is exact. The JavaScript's floating point is not quite: where a colour's
luminance is exactly a threshold, rounding sometimes puts it a hair above, and the software draws it
light where the exact answer is dark. Of the 16,777,216 colours, 845 land exactly on some threshold,
and for 18 of them, each at one threshold (B8 given), the software says light:

    (18,18,18) 4    (39,12,71) 5     (95,13,7) 7      (127,45,39) 15    (143,116,175) 31
    (163,81,75) 24  (175,93,87) 27   (178,15,186) 15  (188,187,4) 43    (193,57,169) 23
    (201,10,57) 13  (205,14,61) 14   (205,69,181) 26  (226,8,114) 15    (229,201,77) 49
    (237,46,93) 22  (248,84,72) 29   (249,58,105) 25

So a picture can differ from the site's in at most a few scattered dots, and only on those colours.
The block keeps the exact answer. (Making the site's JavaScript exact too would be the same whole-number
test, but it changes the e-ink pictures, so it would need a new `DITHER_VERSION`; not done here.)

## Testing

    node build/hdl/dither/test.mjs [out-dir]

Needs Icarus Verilog (`apt-get install iverilog`). In one stream of three frames it sends a photo
from `photos/` at an odd width, every colour on a threshold or one step either side of one (each as
an 8×8 tile, so at every threshold), and random pixels; with random gaps going in and random
back-pressure coming out. It passes when:

- every pixel matches the whole-number model;
- every difference from the site's own `ditherLuminance` is one of the float ties above;
- `sof`, `eol` and the colour come out right;
- with no gaps and no back-pressure, n pixels take n + 2 clocks, with the same output.

It writes the photo as the block drew it to `out-dir/photo-from-hardware.png`.

The test was checked by breaking the block on purpose: a threshold one step too high, one too low,
`>=` for `>`, and one weight off by one each make it fail.

## Size

- **Gates** (Yosys 0.33, generic): about 1,020 two-input gates and 75 flip-flops. The 24 multiplexers
  and flip-flops for `m_rgb` are about a tenth of that; a chip that only needs the bit can drop them.
- **Cyclone V** (Yosys `synth_intel_alm`): about 160 ALUTs and 79 flip-flops. A DE10-Nano has 83,820
  LEs: well under one percent. Quartus may put the multiplications in DSP blocks instead.

```
verilator --lint-only -Wall pb_dither_bayer8.v
yosys -p "read_verilog pb_dither_bayer8.v; synth -top pb_dither_bayer8; stat"
yosys -p "read_verilog pb_dither_bayer8.v; synth_intel_alm -family cyclonev -top pb_dither_bayer8; stat"
```

## Next

- **On the board:** `de10-nano/` puts it on a DE10-Nano, fed by the ARM's Linux; tested here
  against a simulation of the same Verilog, not yet on the board. After that: HDMI in → this →
  HDMI out (or an e-paper panel), at 1080p60 that is 148.5 MHz, one pixel a clock.
- **As a chip:** the same Verilog through OpenLane on an open process (SkyWater 130 nm, GF180 or
  IHP 130 nm) gives a finished layout, its area, timing and power, and a picture of the die.
