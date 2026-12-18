# pb_dither: Platform Designer (Qsys) component for pb_dither_avalon.
# Put this folder in Platform Designer's IP search path (Tools > Options > IP Search Path,
# or copy the folder next to the .qsys file), and it appears under "pelmeniboiler".
package require -exact qsys 16.1

set_module_property NAME pb_dither
set_module_property VERSION 1.0
set_module_property DISPLAY_NAME "pb_dither: Bayer 8x8 dither"
set_module_property DESCRIPTION "The site's e-ink dither: pixels in, two theme colours out, over Avalon-MM"
set_module_property GROUP pelmeniboiler
set_module_property EDITABLE false
set_module_property INSTANTIATE_IN_SYSTEM_MODULE true
set_module_property REPORT_TO_TALKBACK false
set_module_property ALLOW_GREYBOX_GENERATION false

add_fileset QUARTUS_SYNTH QUARTUS_SYNTH "" ""
set_fileset_property QUARTUS_SYNTH TOP_LEVEL pb_dither_avalon
add_fileset_file pb_dither_avalon.v VERILOG PATH pb_dither_avalon.v TOP_LEVEL_FILE
add_fileset_file pb_fifo.v VERILOG PATH pb_fifo.v
add_fileset_file pb_dither_bayer8.v VERILOG PATH ../pb_dither_bayer8.v

add_fileset SIM_VERILOG SIM_VERILOG "" ""
set_fileset_property SIM_VERILOG TOP_LEVEL pb_dither_avalon
add_fileset_file pb_dither_avalon.v VERILOG PATH pb_dither_avalon.v
add_fileset_file pb_fifo.v VERILOG PATH pb_fifo.v
add_fileset_file pb_dither_bayer8.v VERILOG PATH ../pb_dither_bayer8.v

# Clock and reset
add_interface clock clock end
set_interface_property clock clockRate 0
add_interface_port clock clk clk Input 1

add_interface reset reset end
set_interface_property reset associatedClock clock
set_interface_property reset synchronousEdges DEASSERT
add_interface_port reset reset reset Input 1

# Registers: 6 words (see pb_dither_avalon.v), fixed read latency 1, no wait states.
add_interface s0 avalon end
set_interface_property s0 addressUnits WORDS
set_interface_property s0 associatedClock clock
set_interface_property s0 associatedReset reset
set_interface_property s0 bitsPerSymbol 8
set_interface_property s0 burstOnBurstBoundariesOnly false
set_interface_property s0 explicitAddressSpan 0
set_interface_property s0 holdTime 0
set_interface_property s0 linewrapBursts false
set_interface_property s0 maximumPendingReadTransactions 0
set_interface_property s0 readLatency 1
set_interface_property s0 readWaitTime 0
set_interface_property s0 setupTime 0
set_interface_property s0 timingUnits Cycles
set_interface_property s0 writeWaitTime 0
# Reading DATA takes a pixel: nothing may read it ahead or twice.
set_interface_property s0 isMemoryDevice false
set_interface_property s0 isNonVolatileStorage false
set_interface_property s0 printableDevice false

add_interface_port s0 avs_address address Input 3
add_interface_port s0 avs_read read Input 1
add_interface_port s0 avs_readdata readdata Output 32
add_interface_port s0 avs_write write Input 1
add_interface_port s0 avs_writedata writedata Input 32
