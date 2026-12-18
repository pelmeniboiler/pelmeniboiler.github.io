// How dither.c reaches the block: on the board through /dev/mem (pb_io_devmem.c), here
// through a Verilator model of the same Verilog (sim/pb_io_sim.cpp).
#ifndef PB_IO_H
#define PB_IO_H
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

int      pb_open(unsigned long base);   // physical address of the block; 0 on success
uint32_t pb_rd(unsigned off);           // off in bytes
void     pb_wr(unsigned off, uint32_t value);
void     pb_close(void);

#ifdef __cplusplus
}
#endif
#endif
