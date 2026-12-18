# pb_dither on a DE10-Nano

The dither block (`../pb_dither_bayer8.v`) on the DE10-Nano's FPGA, fed by its ARM: Linux sends a
picture's pixels over the lightweight HPS-to-FPGA bridge, the block dithers them, and Linux reads
them back and saves the picture.

| File | |
|---|---|
| `pb_dither_avalon.v` | the block behind an Avalon-MM slave, with a 256-pixel buffer each way |
| `pb_fifo.v` | the buffer |
| `pb_dither_hw.tcl` | the component, for Platform Designer |
| `sw/dither.c` | the Linux program |
| `sw/pb_io_devmem.c` | its register access on the board (`/dev/mem`) |
| `sim/pb_io_sim.cpp` | its register access in simulation (Verilator) |
| `test.mjs` | runs the program against the simulated hardware, checks it against the site |

## Registers

At `0xFF200000` (the bridge) plus the base address Platform Designer gives the component.

| Offset | Name | |
|---|---|---|
| `0x00` | DATA | write a pixel: `{sof[25], eol[24], R, G, B}`. Read one back: `{valid[31], sof[26], eol[25], bit[24], colour[23:0]}`; valid 0 means none was ready |
| `0x04` | STATUS | `{overflow[31], waiting out[24:16], waiting in[8:0]}` |
| `0x08` | LIGHT | the light colour (reset `FFFFFF`) |
| `0x0C` | DARK | the dark colour (reset `000000`) |
| `0x10` | CTRL | write 1: empty the buffers, restart, clear overflow |
| `0x14` | ID | `0x50424431`, "PBD1" |

Keep at most 256 pixels written and not yet read. Then nothing waits and nothing drops. A pixel
written to a full buffer is dropped and sets overflow rather than stalling the bus, because a
stalled bridge hangs the ARM.

## Tried here, before the board

Quartus can't run in this container, so this was checked without it:

- `node test.mjs`: the board's own program, `sw/dither.c`, built against a Verilator model of the
  same Verilog. It sends a photo at 640 and 203 wide, a picture one pixel wide, and a single pixel;
  with the bus idle between accesses and back to back. Every picture matches the site's own
  `ditherLuminance`. Breaking the buffer on purpose makes it fail, and so does overfilling it:
  "pixel 514 never came back", with overflow set, 514 being both buffers plus the pipeline.
- `make lint`: Verilator, no warnings.
- `make dither`: cross-compiles for the board's ARM (`arm-linux-gnueabihf-gcc`) with no warnings.
- Yosys's Cyclone V mapping: about 600 ALUTs, 195 flip-flops, the buffers in MLABs, the
  multiplications in DSP blocks.

What hasn't been tried is Quartus itself and the board. Expect the first Quartus compile to have
something to say.

## On the board

You need Quartus Prime Lite (free; it covers the Cyclone V), the DE10-Nano's System CD from Terasic,
and an SD card with Terasic's Linux image for the board (a MiSTer card runs its own cores; use a
separate card).

1. **Start from Terasic's reference design.** On the System CD it is
   `Demonstrations/SoC_FPGA/DE10_NANO_SoC_GHRD`. Copy it somewhere, and copy this folder (with
   `../pb_dither_bayer8.v` next to it, as here) beside it.
2. **Add the block.** Open `soc_system.qsys` in Platform Designer. Add this folder to the IP search
   path (Tools → Options), and `pb_dither` appears under *pelmeniboiler*. Add it, and connect:
   - `clock` to the same clock as the design's other peripherals (`clk_0.clk`, 50 MHz);
   - `reset` to the same reset as they use;
   - `s0` to `hps_0.h2f_lw_axi_master`.

   Set its base address to `0x0004_0000`. If that's taken, pick a free one; Platform Designer
   shows any overlap. Generate HDL.
3. **Compile.** Open `DE10_NANO_SoC_GHRD.qpf` in Quartus and compile. The top level doesn't
   change: the block has no pins, only the bus.
4. **Make the file the board loads at boot:**
   ```bash
   quartus_cpf -c -o bitstream_compression=on output_files/DE10_NANO_SoC_GHRD.sof soc_system.rbf
   ```
   Copy `soc_system.rbf` over the one on the SD card's FAT partition (keep the old one).
5. **Build the program**, here or on your PC (`make dither`), or on the board (`make dither CC=gcc`),
   and copy `dither` to the board.
6. **Run it.** Make a PPM from any picture (ImageMagick: `convert photo.jpg in.ppm`), then on the
   board:
   ```bash
   sudo ./dither in.ppm out.ppm
   ```
   Add `-a 0xFF2xxxxx` if the base isn't `0x40000`. For a theme's colours, add `-l F4ECD8 -d 21304A`.

   It prints the speed, checks every pixel against the same test in software, and ends with OK.

If ID doesn't read `PBD1`, check the base address. If reading it hangs the board, the bridge is
off: Terasic's boot script turns it on after loading the `.rbf`, but a card whose script doesn't
needs `bridge enable` in U-Boot.

## Speed

Every pixel is one write and at least one read across the lightweight bridge. That bridge, not the
block, sets the speed; the program prints what it gets. The block itself takes a pixel every clock
(50 MHz here). Going faster means feeding it from memory directly (the FPGA-to-SDRAM bridge and a
DMA), which is the next step for video.
