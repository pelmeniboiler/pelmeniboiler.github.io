// pb_io on the board: map the block's registers from /dev/mem (needs root).
#include "pb_io.h"
#include <fcntl.h>
#include <stdio.h>
#include <sys/mman.h>
#include <unistd.h>

#define SPAN 0x1000   // one page; the block uses 0x18 bytes

static volatile uint32_t *regs;
static int fd = -1;

int pb_open(unsigned long base) {
    fd = open("/dev/mem", O_RDWR | O_SYNC);
    if (fd < 0) { perror("/dev/mem (run as root)"); return -1; }
    void *p = mmap(NULL, SPAN, PROT_READ | PROT_WRITE, MAP_SHARED, fd, (off_t)base);
    if (p == MAP_FAILED) { perror("mmap"); close(fd); return -1; }
    regs = (volatile uint32_t *)p;
    return 0;
}

uint32_t pb_rd(unsigned off) { return regs[off / 4]; }

void pb_wr(unsigned off, uint32_t value) { regs[off / 4] = value; }

void pb_close(void) {
    if (regs) munmap((void *)regs, SPAN);
    if (fd >= 0) close(fd);
}
