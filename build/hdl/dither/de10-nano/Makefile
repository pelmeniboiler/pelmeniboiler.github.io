# make dither       the program for the board (on the board: make dither CC=gcc)
# make dither-sim   the same program against a Verilator model of the Verilog, on any Linux
# make lint         Verilator's warnings on the Verilog
OBJ  = sim-obj
RTL  = pb_dither_avalon.v pb_fifo.v ../pb_dither_bayer8.v

ifeq ($(origin CC),default)
CC = arm-linux-gnueabihf-gcc
endif

dither: sw/dither.c sw/pb_io_devmem.c sw/pb_io.h
	$(CC) -O2 -Wall -Wextra -o $@ sw/dither.c sw/pb_io_devmem.c

dither-sim: sw/dither.c sim/pb_io_sim.cpp sw/pb_io.h $(RTL)
	verilator --cc --exe --build -O2 -Wall -Wno-fatal --top-module pb_dither_avalon --Mdir $(OBJ) \
		-CFLAGS -O2 -o ../$@ $(RTL) $(abspath sim/pb_io_sim.cpp) $(abspath sw/dither.c)

lint:
	verilator --lint-only -Wall --top-module pb_dither_avalon $(RTL)

clean:
	rm -rf dither dither-sim $(OBJ)

.PHONY: lint clean
