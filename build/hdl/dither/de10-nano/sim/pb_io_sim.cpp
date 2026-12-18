// pb_io in simulation: the same calls as on the board, made to a Verilator model of
// pb_dither_avalon as Avalon-MM bus cycles. Each access is followed by a few idle clocks,
// as the real bridge takes several FPGA clocks per access.
#include "../sw/pb_io.h"
#include "Vpb_dither_avalon.h"
#include "verilated.h"
#include <cstdio>
#include <cstdlib>

static VerilatedContext *ctx;
static Vpb_dither_avalon *top;
static unsigned idle = 3;

static void tick() {
    top->clk = 0; top->eval();
    top->clk = 1; top->eval();
}

extern "C" int pb_open(unsigned long base) {
    (void)base;
    ctx = new VerilatedContext;
    top = new Vpb_dither_avalon(ctx);
    if (const char *s = std::getenv("PB_SIM_IDLE")) idle = std::atoi(s);
    top->avs_read = 0; top->avs_write = 0; top->avs_address = 0; top->avs_writedata = 0;
    top->reset = 1;
    for (int i = 0; i < 4; i++) tick();
    top->reset = 0;
    tick();
    return 0;
}

extern "C" uint32_t pb_rd(unsigned off) {
    top->avs_address = off / 4;
    top->avs_read = 1;
    tick();                                  // readdata is registered on this edge
    top->avs_read = 0;
    uint32_t v = top->avs_readdata;
    for (unsigned i = 0; i < idle; i++) tick();
    return v;
}

extern "C" void pb_wr(unsigned off, uint32_t value) {
    top->avs_address = off / 4;
    top->avs_writedata = value;
    top->avs_write = 1;
    tick();
    top->avs_write = 0;
    for (unsigned i = 0; i < idle; i++) tick();
}

extern "C" void pb_close(void) {
    if (!top) return;
    top->final();
    delete top;
    delete ctx;
    top = nullptr;
}
