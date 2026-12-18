// dither: send a picture through pb_dither on the FPGA and save what comes back.
//
//   dither [-a ADDRESS] [-l RRGGBB] [-d RRGGBB] in.ppm out.ppm
//
// in.ppm is a binary PPM (P6, 8 bits; `convert photo.jpg in.ppm` makes one). out.ppm is the
// same size in the two colours (-l light, -d dark; e-ink white and black by default).
// ADDRESS is the block's physical address: 0xFF200000, the lightweight bridge, plus the base
// Platform Designer gave it (default 0xFF240000, for base 0x40000).
//
// It checks every pixel as it comes back: against the same whole-number test in software,
// that the colour follows the bit, and that the line and frame marks are where they belong.
#include "pb_io.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

enum { R_DATA = 0x00, R_STATUS = 0x04, R_LIGHT = 0x08, R_DARK = 0x0C, R_CTRL = 0x10, R_ID = 0x14 };
#define PB_ID   0x50424431u   /* "PBD1" */
#define DEPTH   256           /* pixels each buffer holds: never more than this in flight */
#define PATIENCE 1000000      /* empty reads before giving up on a pixel */

static const unsigned char BAYER8[64] = {
     0, 32,  8, 40,  2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26,
    12, 44,  4, 36, 14, 46,  6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
     3, 35, 11, 43,  1, 33,  9, 41, 51, 19, 59, 27, 49, 17, 57, 25,
    15, 47,  7, 39, 13, 45,  5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
};

// The site's ditherLuminance (build/images.mjs), in the block's exact whole numbers.
static int light_at(const unsigned char *p, int x, int y) {
    long sum = 1063L * p[0] + 3576L * p[1] + 361L * p[2];
    return sum > 20000L * BAYER8[(y & 7) * 8 + (x & 7)] + 10000L;
}

static int skip_space_and_comments(FILE *f) {
    int c;
    while ((c = fgetc(f)) != EOF) {
        if (c == '#') { while ((c = fgetc(f)) != EOF && c != '\n') ; }
        else if (c != ' ' && c != '\t' && c != '\n' && c != '\r') { ungetc(c, f); return 0; }
    }
    return -1;
}

static unsigned char *read_ppm(const char *path, int *w, int *h) {
    FILE *f = fopen(path, "rb");
    if (!f) { perror(path); return NULL; }
    int maxval = 0;
    char magic[3] = {0};
    if (fread(magic, 1, 2, f) != 2 || strcmp(magic, "P6") != 0
        || skip_space_and_comments(f) || fscanf(f, "%d", w) != 1
        || skip_space_and_comments(f) || fscanf(f, "%d", h) != 1
        || skip_space_and_comments(f) || fscanf(f, "%d", &maxval) != 1
        || maxval != 255 || fgetc(f) == EOF || *w <= 0 || *h <= 0) {
        fprintf(stderr, "%s: not an 8-bit binary PPM (P6)\n", path);
        fclose(f);
        return NULL;
    }
    size_t n = (size_t)*w * *h * 3;
    unsigned char *px = (unsigned char *)malloc(n);
    if (!px || fread(px, 1, n, f) != n) { fprintf(stderr, "%s: too short\n", path); free(px); px = NULL; }
    fclose(f);
    return px;
}

static double now(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec + t.tv_nsec / 1e9;
}

int main(int argc, char **argv) {
    unsigned long base = 0xFF240000ul;
    unsigned light = 0xFFFFFF, dark = 0x000000;
    int a = 1;
    for (; a + 1 < argc && argv[a][0] == '-'; a += 2) {
        if (!strcmp(argv[a], "-a")) base = strtoul(argv[a + 1], NULL, 0);
        else if (!strcmp(argv[a], "-l")) light = strtoul(argv[a + 1], NULL, 16) & 0xFFFFFF;
        else if (!strcmp(argv[a], "-d")) dark = strtoul(argv[a + 1], NULL, 16) & 0xFFFFFF;
        else break;
    }
    if (argc - a != 2) {
        fprintf(stderr, "usage: dither [-a ADDRESS] [-l RRGGBB] [-d RRGGBB] in.ppm out.ppm\n");
        return 2;
    }

    int w, h;
    unsigned char *in = read_ppm(argv[a], &w, &h);
    if (!in) return 1;
    long n = (long)w * h;
    unsigned char *out = (unsigned char *)malloc((size_t)n * 3);
    if (!out) return 1;

    if (pb_open(base)) return 1;
    uint32_t id = pb_rd(R_ID);
    if (id != PB_ID) {
        fprintf(stderr, "no pb_dither at 0x%08lx (ID reads 0x%08x, not 0x%08x)\n", base, id, PB_ID);
        pb_close();
        return 1;
    }
    pb_wr(R_CTRL, 1);
    pb_wr(R_LIGHT, light);
    pb_wr(R_DARK, dark);

    long sent = 0, got = 0, wrong_bit = 0, wrong_colour = 0, wrong_marks = 0;
    double t0 = now();
    while (got < n) {
        // Fill: never more than DEPTH pixels in flight, so nothing waits and nothing drops.
        while (sent < n && sent - got < DEPTH) {
            int x = sent % w;
            const unsigned char *p = in + sent * 3;
            pb_wr(R_DATA, (uint32_t)(sent == 0) << 25 | (uint32_t)(x == w - 1) << 24
                          | (uint32_t)p[0] << 16 | (uint32_t)p[1] << 8 | p[2]);
            sent++;
        }
        // Drain.
        while (got < sent) {
            uint32_t v;
            long tries = 0;
            while (!((v = pb_rd(R_DATA)) & 0x80000000u)) {
                if (++tries > PATIENCE) {
                    fprintf(stderr, "pixel %ld never came back (STATUS 0x%08x)\n", got, pb_rd(R_STATUS));
                    pb_close();
                    return 1;
                }
            }
            int x = got % w, y = got / w;
            int bit = v >> 24 & 1;
            unsigned colour = v & 0xFFFFFF;
            if (bit != light_at(in + got * 3, x, y)) wrong_bit++;
            if (colour != (bit ? light : dark)) wrong_colour++;
            if ((int)(v >> 26 & 1) != (got == 0) || (int)(v >> 25 & 1) != (x == w - 1)) wrong_marks++;
            out[got * 3] = colour >> 16;
            out[got * 3 + 1] = colour >> 8;
            out[got * 3 + 2] = colour;
            got++;
        }
    }
    double t = now() - t0;
    uint32_t status = pb_rd(R_STATUS);
    pb_close();

    FILE *f = fopen(argv[a + 1], "wb");
    if (!f) { perror(argv[a + 1]); return 1; }
    fprintf(f, "P6\n%d %d\n255\n", w, h);
    fwrite(out, 1, (size_t)n * 3, f);
    fclose(f);

    printf("%dx%d: %ld pixels in %.3f s (%.2f Mpixel/s over the bus)\n", w, h, n, t, n / t / 1e6);
    printf("differ from software: %ld; colour wrong: %ld; line marks wrong: %ld; overflow: %u\n",
           wrong_bit, wrong_colour, wrong_marks, status >> 31);
    int ok = !wrong_bit && !wrong_colour && !wrong_marks && !(status >> 31);
    puts(ok ? "OK" : "FAILED");
    free(in);
    free(out);
    return ok ? 0 : 1;
}
