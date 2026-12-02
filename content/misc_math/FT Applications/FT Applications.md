# FT Applications

In this article I want to continue with exploring the Fourier Transform (FT) by showcasing some of its applications. 


The first application will be audio visualization and filtering.
ILL PROBABLY SPLIT UP THESE INTO SEPARATE ARTICLES PER APPLICATION OTHERWISE ITS GONNA GET TOO LONG.



In this article I want to continue exploring the Fourier Transform (FT) by showing some of its applications. In the [previous article](article.html?slug=\misc_math\DFT\DFT%20and%20FFT) <!-- TODO: verify slug --> we derived the DFT and optimized it into the radix-2 FFT. Now we will put it to work.
w
The first application is real-time audio visualization: we will capture sound from a microphone, store it, transform it with an FFT we write ourselves, and draw its spectrum on screen.

The main sections will be:
- [The Pipeline at a Glance](#the-pipeline-at-a-glance)
- [From Python to C: The Recursive FFT](#from-python-to-c-the-recursive-fft)
    - [Complex Numbers in C](#complex-numbers-in-c)
    - [A Direct Translation](#a-direct-translation)
    - [The Cost of Recursion](#the-cost-of-recursion)
- [The Iterative, In-Place FFT](#the-iterative-in-place-fft)
    - [Unrolling the Recursion](#unrolling-the-recursion)
    - [Where Bit Reversal Comes From](#where-bit-reversal-comes-from)
    - [Precomputing the Twiddle Factors](#precomputing-the-twiddle-factors)
    - [The FFT Plan](#the-fft-plan)
    - [Testing the FFT](#testing-the-fft)
- [Getting Audio In](#getting-audio-in)
    - [Sample Rate](#sample-rate)
    - [Sample Format and Bit Depth](#sample-format-and-bit-depth)
    - [Channels](#channels)
    - [Device Period and Latency](#device-period-and-latency)
    - [Capturing with miniaudio](#capturing-with-miniaudio)
- [Storage: The Data Pipeline](#storage-the-data-pipeline)
    - [The Producer–Consumer Problem](#the-producerconsumer-problem)
    - [The Ring Buffer](#the-ring-buffer)
    - [The Mirrored Ring Buffer](#the-mirrored-ring-buffer)
    - [Sizing the Buffer](#sizing-the-buffer)
- [The Sliding Window](#the-sliding-window)
    - [Frame Length and Resolution](#frame-length-and-resolution)
    - [Hop Size and Overlap](#hop-size-and-overlap)
    - [The Real-Time Budget](#the-real-time-budget)
    - [Spectral Leakage and Windowing](#spectral-leakage-and-windowing)
    - [The Analysis Loop](#the-analysis-loop)
- [From Complex Numbers to Pixels](#from-complex-numbers-to-pixels)
    - [Magnitude and Phase](#magnitude-and-phase)
    - [Only Half the Bins](#only-half-the-bins)
    - [Normalization and Decibels](#normalization-and-decibels)
    - [Mapping to the Screen](#mapping-to-the-screen)
    - [Smoothing](#smoothing)
    - [The Rubber Band Visualization](#the-rubber-band-visualization)
- [Putting It All Together](#putting-it-all-together)
- [Filtering](#filtering)
- [Conclusion](#conclusion)


# The Pipeline at a Glance

This is a high level diagram of the data pipeline we will make in this article and the different computation steps therein.
<iframe
  src="./content/misc_math/FT Applications/pipeline_diagram.html"
  width="100%"
  height="200"
  scrolling="no"
  loading="lazy"
  title="Audio Visualization Pipeline"
  style="display:block;width:100%;border:none;overflow:hidden;border-radius:12px;margin:20px 0;">
</iframe>


# From Python to C: The Recursive FFT

First lets review the more abstracted python style pseudocode from the last article. For brevities sake I will not reexplain the pseudocode here, if you would like a recap please review the last article.

```py
def FFT(x):
    N = len(x)

    # Base case: DFT of a single element
    if N == 1: return x

    H = N // 2 # Half

    # Split the input into pairwise sums and differences
    a = [0] * H
    b = [0] * H

    for n in range(H):
        a[n] = x[n] + x[n + H]
        b[n] = (x[n] - x[n + H]) * exp(-2j * pi * n / N) # apply twiddle factor

    # Recursively compute the two half-sized DFTs
    A = FFT(a)  # Even frequency outputs
    B = FFT(b)  # Odd frequency outputs

    # Interleave the results into their correct positions
    X = [0] * N

    for r in range(H):
        X[2*r]     = A[r]
        X[2*r + 1] = B[r]

    return X
```

```py
def IFFT(X):
    N = len(X)

    def inverse_recursive(v):
        M = len(v)

        # Base case: transform of a single element
        if M == 1:    return v

        H = M // 2

        # Pairwise sums and differences
        a = [0] * H
        b = [0] * H

        for n in range(H):
            a[n] = v[n] + v[n + H]
            b[n] = (v[n] - v[n + H]) * exp(2j * pi * n / M) # Note: positive exponent

        # Recursively compute two half-sized transforms
        A = inverse_recursive(a)
        B = inverse_recursive(b)

        # Interleave the results
        result = [0] * M

        for r in range(H):
            result[2*r]     = A[r]
            result[2*r + 1] = B[r]

        return result

    # Normalize once by the original length N
    x = inverse_recursive(X)
    return [value / N for value in x]

```
Lets now convert this higher level python code to a C program!

## Complex Numbers in C

First, lets define a struct for complex numbers and some helper functions.

```c
typedef struct { float re, im; } cpx;

// Note: 'static inline' allows us to:
// 1. static - restrict the functions visibility to the current file
// 2. inline - is a suggestion to the compiler to directly replace function calls with the code in the function thus eliminating some call overhead

static inline cpx cadd(cpx a, cpx b) { return (cpx){ a.re + b.re, a.im + b.im }; }
static inline cpx csub(cpx a, cpx b) { return (cpx){ a.re - b.re, a.im - b.im }; }

// FOIL and substitute i^2=-1 to get this equation
static inline cpx cmul(cpx a, cpx b) {
    return (cpx){ a.re*b.re - a.im*b.im, a.re*b.im + a.im*b.re };
}
```

## A Direct Translation

<style>
  .code-tabs { margin: 24px 0; border: 1px solid #333; border-radius: 10px; overflow: hidden; background: #121212; }
  .code-tabs > input { display: none; }
  .code-tabs > label {
    display: inline-block; padding: 8px 18px; cursor: pointer; user-select: none;
    font-family: system-ui, sans-serif; font-size: 0.9em; color: #9a9a9a;
    border-bottom: 2px solid transparent;
  }
  .code-tabs > input:checked + label { color: #fff; border-bottom-color: #4cc9f0; }
  .code-tabs > .code-tab-panel { display: none; border-top: 1px solid #333; }
  .code-tabs > .code-tab-panel pre { margin: 0; padding: 16px; overflow-x: auto; }
  .code-tabs > input:nth-of-type(1):checked ~ .code-tab-panel:nth-of-type(1),
  .code-tabs > input:nth-of-type(2):checked ~ .code-tab-panel:nth-of-type(2) { display: block; }
</style>

<div class="code-tabs">
  <input type="radio" name="fft-recursive" id="fft-recursive-c" checked>
  <label for="fft-recursive-c">C</label>
  <input type="radio" name="fft-recursive" id="fft-recursive-py">
  <label for="fft-recursive-py">Python</label>
<div class="code-tab-panel">

<pre><code class="language-c">#include &lt;math.h&gt;
#include &lt;stdlib.h&gt;

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

typedef struct { float re, im; } cpx;

static inline cpx cadd(cpx a, cpx b) { return (cpx){ a.re + b.re, a.im + b.im }; }
static inline cpx csub(cpx a, cpx b) { return (cpx){ a.re - b.re, a.im - b.im }; }
static inline cpx cmul(cpx a, cpx b) {
    return (cpx){ a.re*b.re - a.im*b.im, a.re*b.im + a.im*b.re };
}
static inline cpx cexpi(float theta) {            // e^{i*theta} via Euler's formula
    return (cpx){ cosf(theta), sinf(theta) };
}

// Recursive radix-2 decimation-in-frequency FFT.
// N must be a power of two. Reads x[0..N-1], writes X[0..N-1].
void fft_recursive(const cpx *x, cpx *X, int N) {
    // Base case: DFT of a single element
    if (N == 1) { X[0] = x[0]; return; }

    int H = N / 2; // Half

    // Scratch space for a, b, A, B (one allocation per call!)
    cpx *tmp = malloc(4 * H * sizeof(cpx));
    if (!tmp) abort(); // if we cant allocate that much memory abort

    cpx *a = tmp, *b = tmp + H, *A = tmp + 2*H, *B = tmp + 3*H;

    // Split the input into pairwise sums and differences
    for (int n = 0; n &lt; H; n++) {
        a[n] = cadd(x[n], x[n + H]);
        b[n] = cmul(csub(x[n], x[n + H]),
                    cexpi(-2.0f * (float)M_PI * n / N));   // apply twiddle factor
    }

    // Recursively compute the two half-sized DFTs
    fft_recursive(a, A, H);                         // Even frequency outputs
    fft_recursive(b, B, H);                         // Odd frequency outputs

    // Interleave the results into their correct positions
    for (int r = 0; r &lt; H; r++) {
        X[2*r]     = A[r];
        X[2*r + 1] = B[r];
    }

    free(tmp);
}</code></pre>

</div>
<div class="code-tab-panel">

<pre><code class="language-python">def FFT(x):
    N = len(x)

    # Base case: DFT of a single element
    if N == 1: return x

    H = N // 2 # Half

    # Split the input into pairwise sums and differences
    a = [0] * H
    b = [0] * H

    for n in range(H):
        a[n] = x[n] + x[n + H]
        b[n] = (x[n] - x[n + H]) * exp(-2j * pi * n / N) # apply twiddle factor

    # Recursively compute the two half-sized DFTs
    A = FFT(a)  # Even frequency outputs
    B = FFT(b)  # Odd frequency outputs

    # Interleave the results into their correct positions
    X = [0] * N

    for r in range(H):
        X[2*r]     = A[r]
        X[2*r + 1] = B[r]

    return X</code></pre>

</div>
</div>

## The Cost of Recursion


The C code above is a pretty direct translation of the Python code, but at this lower level of abstraction we can see some unoptimal mallocs and computations.

**Memory:** Every call of size $m$ allocates scratch space for $a$, $b$, $A$ and $B$, each of length $m/2$, for a total of $2m$ complex values. At recursion depth $j$ there are $2^j$ calls, each of size $N/2^j$, so every level allocates the same total:

$$2^j\cdot 2\frac{N}{2^j}=2N$$

Summed over the $\log_2 N$ levels that do work, one FFT allocates $2N\log_2 N$ complex values, spread across

$$1+2+4+\dots+\frac N2=N-1$$

calls to `malloc`. That is one per non-base-case call, the $N$ base cases allocate nothing.

Not all of this memory is alive at once, though. A call cannot free its buffer until both of its children have returned, because the children read their inputs from $a$ and $b$ and write their outputs into $A$ and $B$. But the recursion runs depth first: the entire subtree of `fft_recursive(a, A, H)` finishes, freeing as it goes, before `fft_recursive(b, B, H)` begins. So at any moment only the buffers along the current path from the root call to the current call are alive, one per level:

$$4\cdot\frac N2+4\cdot\frac N4+\dots+4\cdot1=4(N-1)\ \text{complex values}$$

With 8 bytes per `cpx` (two floats), an FFT of size $N=1024$ peaks at $4\cdot1023=4092$ values, about **32 KB**, but allocates $2\cdot1024\cdot10=20{,}480$ values, about **160 KB**, through **1023 calls to `malloc`**, every time it runs.

**Computation:** Each call also recomputes its twiddle factors with `cosf` and `sinf`. A call of size $m$ computes $m/2$ of them, so each level computes $N/2$, and the whole FFT computes $\frac N2\log_2 N$ cosine–sine pairs. Yet as we saw when deriving the FFT, every twiddle used anywhere in the recursion is one of the same $N/2$ values $W_N^0,W_N^1,\dots,W_N^{N/2-1}$, since $W_m^j=W_N^{jN/m}$. For $N=1024$, that is 5,120 evaluations of `cosf`/`sinf` to produce only 512 distinct numbers. On top of that, the interleave step copies $N$ values at every level, which adds $N\log_2 N$ copies that do no arithmetic at all.

None of this matters for a single FFT, but if we want our visualizer to run as close to real-time as possible we have to do better. (Granted: premature optimization is the root of all evil, and realistically the visualization program bottleneck will be rendering not computing the FFT). Worse, `malloc` takes an unpredictable amount of time, which is exactly what we want to avoid in a real-time loop.

The fixes suggest themselves:

1. **Precompute** everything that depends only on $N$ (the twiddle factors) once, at startup.
2. **Work in place**, inside the single buffer we were given, so no scratch memory is needed at all.
3. **Replace the recursion with loops**, which removes the per-call overhead and, as we will see, turns the interleaving into a single reordering at the very end.

That is the iterative FFT.

# The Iterative, In-Place FFT

## Unrolling the Recursion

To see how we can unroll the recursive calls, let's visualize how the program recurses for $N = 8$.

<iframe
  src="./content/misc_math/FT%20Applications/butterfly_stages.html"
  width="100%"
  height="800"
  scrolling="no"
  loading="lazy"
  title="FFT Butterfly Stages"
  style="display:block;width:100%;border:none;overflow:hidden;border-radius:12px;margin:20px 0;">
</iframe>

(I added the butterfly diagram because it is often used to visualize the FFT computation, but in my opinion it is quite indecipherable, which is why I made the matrix visualization in the last article. Nonetheless it does demonstrate how every output is constructed from every input. The green lines are the sums that become $a[n]$, and the red lines are the differences that become $b[n]$.)

Let's start small with $N=4$, so there are only two stages. The first stage is the split from the previous article:

$$
\begin{aligned}
a[0]&=x[0]+x[2] & a[1]&=x[1]+x[3]\\
b[0]&=(x[0]-x[2])\,W_4^0 & b[1]&=(x[1]-x[3])\,W_4^1
\end{aligned}
$$

The second stage applies the same split again, but now to each half on its own, with blocks of size 2:

$$
\begin{aligned}
X[0]&=a[0]+a[1] & X[2]&=(a[0]-a[1])\,W_2^0\\
X[1]&=b[0]+b[1] & X[3]&=(b[0]-b[1])\,W_2^0
\end{aligned}
$$

(Here $W_2^0=W_4^0=1$.)

The key thing to notice is that **the second stage never looks at $x$**. It only needs $a$ and $b$, the outputs of the first stage. This is true at every size: each stage takes the $N$ values produced by the stage before it and applies the same sum/difference split to blocks half as long. For $N=8$:

    stage 1:  [ x0  x1  x2  x3  x4  x5  x6  x7 ]      1 block  of size 8
    stage 2:  [ ·   ·   ·   · ][ ·   ·   ·   · ]      2 blocks of size 4
    stage 3:  [ ·   · ][ ·   · ][ ·   · ][ ·   · ]    4 blocks of size 2

The recursion computes these blocks in a roundabout order: it finishes everything inside the left half before it ever starts the right half. But since a stage depends only on the stage before it, and blocks within a stage never interact, we don't need the recursion to keep track of anything. We can simply compute the whole of stage 1, then the whole of stage 2, and so on. Each layer of the butterfly diagram is one stage, and each stage is a simple loop over the previous one.

### Doing it in place

There is a second, even more useful observation, the elements with some index in the next layer depends on exactly the indexed elements in the previous layer. Look at a single butterfly in the diagram: it reads two slots, $x[n]$ and $x[n+\text{half}]$, and writes exactly those same two slots, and no other butterfly in that stage touches them. Once a butterfly has read its two inputs, nothing else will ever need the old values. So we can overwrite them:

$$x[n]\leftarrow x[n]+x[n+\text{half}],\qquad x[n+\text{half}]\leftarrow\left(x[n]-x[n+\text{half}]\right)W$$

That means one buffer of length $N$ holds the input, every intermediate stage and the final output, with no scratch arrays and no `malloc`. The only complication is visible in our $N=4$ example: if every value is written back into the slot it came from, slot 1 ends up holding $X[2]$ instead of $X[1]$. We will come back to that in the next section.

### Twiddles from one table

The last ingredient before unrolling is the twiddle factors. A block of size $m$ needs the twiddles $W_m^j$ for $j=0,\dots,m/2-1$. Using the identity from the previous article,

$$W_m^j=W_N^{\,j\cdot N/m}$$

every one of them is already in the size-$N$ table $W_N^0,W_N^1,\dots,W_N^{N/2-1}$. A block of size $m$ simply reads every $(N/m)$th entry. In the first stage the stride is 1, in the second it is 2, then 4, and so on. This means we just have to store a single $N$ sized table of twiddle values and iterate over them with different strides for different blocks.

### Building the loops

Now we can write the whole thing, from the inside out.

**One block.** Every block in a stage does the same thing: pair each element in its top half with the element `half` positions below it, and do the split. For a block that starts at `start` and has length `size`:

```c
int half = size / 2;
for (int j = 0; j < half; j++) {
    cpx a = buf[start + j];
    cpx b = buf[start + j + half];
    buf[start + j]        = cadd(a, b);
    buf[start + j + half] = cmul(csub(a, b), tw[j * step]);
}
```

**Every block in a stage.** The blocks of a stage sit end to end in the buffer, so we walk across them:

```c
for (int start = 0; start < N; start += size) {
    /* the loop above */
}
```

This single pass is one stage of the butterfly diagram: one column of green and red lines.

**Every stage.** Finally, we move from one stage to the next. Each stage halves the block size and doubles the stride into the twiddle table. We stop at blocks of size 2, because a block of size 1 is already its own DFT:

```c
for (int size = N; size >= 2; size /= 2) {
    int step = N / size;
    /* the loop over blocks above */
}
```

Putting the three pieces together gives the whole FFT, with no recursion, no scratch arrays and no repeated `cosf`/`sinf`:

```c
for (int size = N; size >= 2; size /= 2) {             // each stage
    int half = size / 2;
    int step = N / size;                               // stride into the twiddle table
    for (int start = 0; start < N; start += size) {    // each block in the stage
        for (int j = 0; j < half; j++) {               // each butterfly in the block
            cpx a = buf[start + j];
            cpx b = buf[start + j + half];
            buf[start + j]        = cadd(a, b);
            buf[start + j + half] = cmul(csub(a, b), tw[j * step]);
        }
    }
}
```

Every butterfly in the diagram is exactly one pass through the innermost loop: $\log_2 N$ stages of $N/2$ butterflies each, which is the $O(N\log_2 N)$ we derived in the previous article, now visible directly in the loop structure.

The only work left over is the reordering we gave up by working in place: the outputs end up in the order $X[0],X[4],X[2],X[6],X[1],X[5],X[3],X[7]$. Where does that order come from?

## Where Bit Reversal Comes From



<!--
  Key idea: skip the "interleave the results" step and just store A then B at each level.
  The output then comes out in bit-reversed order: 0 4 2 6 1 5 3 7 for N = 8.
  Include the binary table (position / binary / reversed).
  The bit-reversal table is just every skipped interleave, undone once at the end.
-->



```c
// once at startup: rev[] holds N entries
for (uint32_t i = 0; i < N; i++) {
    uint32_t r = 0, x = i;
    for (int b = 0; b < log2n; b++) {
        r = (r << 1) | (x & 1);
        x >>= 1;
    }
    rev[i] = r;
}
```

## Precomputing the Twiddle Factors

<!--
  The twiddle factors W_N^n already appeared in the odd-index branch of the last article.
  One table of N/2 entries serves every stage, because W_m^j = W_N^(j·N/m): the α-identity from the previous article.
  Two reasons to precompute: speed (no sin/cos in the hot path) and accuracy (compute in double, store as float).
-->

```c
for (int k = 0; k < N/2; k++) {
    double a = -2.0 * M_PI * k / N;
    tw[k].re = (float)cos(a);
    tw[k].im = (float)sin(a);
}
```

## The FFT Plan

<!--
  Everything that depends only on N is computed once and stored in a plan; the FFT itself takes the plan and an in-place buffer.
  Note that the stage loop below is the a[n] / b[n] split from the previous article, line for line.
-->

```c
typedef struct {
    int       n, log2n;
    cpx      *twiddle;   // W_N^k, k = 0 .. N/2-1
    uint32_t *bitrev;    // bit-reversal permutation
} FFTPlan;

void fft_forward(const FFTPlan *p, cpx *buf) {
    int N = p->n;

    // log2(N) stages, from the full size down to 2: the same split as the recursion
    for (int size = N; size >= 2; size >>= 1) {
        int half = size >> 1;
        int step = N / size;                         // W_size^j == W_N^(j*step)
        for (int start = 0; start < N; start += size) {
            for (int j = 0; j < half; j++) {
                cpx a = buf[start + j];
                cpx b = buf[start + j + half];
                buf[start + j]        = cadd(a, b);                            // a[n]
                buf[start + j + half] = cmul(csub(a, b), p->twiddle[j * step]); // b[n]
            }
        }
    }

    // the output is in bit-reversed order: undo all the skipped interleaves at once
    for (int i = 0; i < N; i++) {
        int j = p->bitrev[i];
        if (i < j) { cpx t = buf[i]; buf[i] = buf[j]; buf[j] = t; }
    }
}
```

## Testing the FFT

<!--
  1. Compare against the naive O(N^2) DFT from the previous article (max error should be around 1e-6).
  2. An impulse should give a flat spectrum; a constant should give energy only in bin 0.
  3. A bin-centred sine should give a single spike.
  4. Round trip: IFFT(X) = conj(FFT(conj(X))) / N, the conjugate trick from the last article.
  5. TEASER: a sine that is NOT bin-centred smears across many bins. Why? Hold that thought until Spectral Leakage.
-->


# Getting Audio In

<!--
  Microphone parameters: the numbers that define the signal before we touch it.
  Close the section with a summary table: parameter / typical value / what it controls.
-->

## Sample Rate

<!--
  44.1 kHz vs 48 kHz. Human hearing tops out near 20 kHz, and the Nyquist frequency f_N = fs/2 (from the sampling section
  of the previous article) explains why both rates sit just above 40 kHz. One sample at 48 kHz lasts about 20.8 µs.
-->

## Sample Format and Bit Depth

<!--
  int16 vs float32. Converting int16 to [-1, 1) means dividing by 32768.
  16 bits gives about 96 dB of dynamic range (20·log10(2^16)), which later sets the floor of the dB axis.
  miniaudio can do this conversion for us (we ask for ma_format_f32), but show what it is doing.
-->

## Channels

<!-- Mono for analysis: request 1 channel, or average L and R. -->

## Device Period and Latency

<!--
  The device delivers samples in chunks (periods) of its own choosing, typically 128 to 1024 frames.
  Period latency = period / fs.
  KEY POINT: the chunk size has nothing to do with our FFT size N. That mismatch is the problem the next section solves.
-->

## Capturing with miniaudio

<!--
  miniaudio: a single public-domain C header, cross-platform, with a callback model.
  The callback runs on a real-time thread. Rules: no malloc, no locks, no printf or file I/O, no unbounded work.
  Copy the samples into the ring buffer and return.
-->

```c
#define MINIAUDIO_IMPLEMENTATION
#include "miniaudio.h"

static void data_callback(ma_device *dev, void *output, const void *input, ma_uint32 frame_count) {
    MirrorRing *ring = (MirrorRing *)dev->pUserData;
    mr_write(ring, (const float *)input, frame_count);   // copy and return, nothing else
    (void)output;
}

int audio_start(ma_device *device, MirrorRing *ring) {
    ma_device_config cfg   = ma_device_config_init(ma_device_type_capture);
    cfg.capture.format     = ma_format_f32;   // miniaudio converts from the device format
    cfg.capture.channels   = 1;               // mono
    cfg.sampleRate         = 48000;
    cfg.periodSizeInFrames = 256;             // a request; the device may choose differently
    cfg.dataCallback       = data_callback;
    cfg.pUserData          = ring;

    if (ma_device_init(NULL, &cfg, device) != MA_SUCCESS) return -1;
    return ma_device_start(device) == MA_SUCCESS ? 0 : -1;
}
```


# Storage: The Data Pipeline

## The Producer–Consumer Problem

<!--
  The producer (audio thread) writes chunks of whatever size the device picks.
  The consumer (main loop) wants exactly N samples at a time, on a different thread.
  We need a buffer in between that never blocks the producer.
-->

## The Ring Buffer

<!--
  - A single-producer, single-consumer (SPSC) FIFO.
  - Power-of-two capacity, so wrapping an index is a bit-mask instead of a modulo.
  - head and tail only ever increase; they are masked only when indexing memory.
    "Sample #1,000,000" therefore has a well-defined slot: index & mask.
  - One writer and one reader need only acquire/release atomics, not a mutex.
  - Diagram: absolute index vs memory slot.
-->

## The Mirrored Ring Buffer

<!--
  Problem: a frame of N samples can straddle the end of the array.
  Fix: write every sample twice, at slot and at slot + cap. Any window of N <= cap samples is then contiguous.
  Why the read never overruns: it starts at s < cap and needs N <= cap samples, so it ends before 2·cap.
  Trade-off: double memory and double writes (trivial for audio) in exchange for no wrap-around logic.
-->

```c
#include <stdatomic.h>

typedef struct {
    float *data;            // 2 * cap floats: every sample is stored at slot and slot + cap
    size_t cap, mask;       // cap is a power of two; mask = cap - 1
    _Atomic size_t head;    // written only by the producer (audio callback)
    _Atomic size_t tail;    // written only by the consumer (analysis loop)
} MirrorRing;

size_t mr_write(MirrorRing *rb, const float *src, size_t n) {
    size_t h = atomic_load_explicit(&rb->head, memory_order_relaxed);
    size_t t = atomic_load_explicit(&rb->tail, memory_order_acquire);
    size_t free_ = rb->cap - (h - t);
    if (n > free_) n = free_;                       // full: drop, never block
    for (size_t i = 0; i < n; i++) {
        size_t s = (h + i) & rb->mask;
        rb->data[s]           = src[i];
        rb->data[s + rb->cap] = src[i];             // the mirror copy
    }
    atomic_store_explicit(&rb->head, h + n, memory_order_release);
    return n;
}

// a pointer to n contiguous unread samples, or NULL if not enough yet (requires n <= cap)
const float *mr_peek(const MirrorRing *rb, size_t n) {
    size_t t = atomic_load_explicit(&rb->tail, memory_order_relaxed);
    size_t h = atomic_load_explicit(&rb->head, memory_order_acquire);
    if (h - t < n) return NULL;
    return rb->data + (t & rb->mask);
}

void mr_advance(MirrorRing *rb, size_t n) {
    size_t t = atomic_load_explicit(&rb->tail, memory_order_relaxed);
    atomic_store_explicit(&rb->tail, t + n, memory_order_release);
}
```

<iframe
  src="./content/misc_math/FFT_Audio/mirrored_ring_buffer.html"
  width="100%"
  height="600"
  scrolling="no"
  loading="lazy"
  title="Mirrored Ring Buffer"
  style="display:block;width:100%;border:none;overflow:hidden;border-radius:12px;margin:20px 0;">
</iframe>

## Sizing the Buffer

<!--
  Capacity must be >= N plus a backlog for a slow render frame. 4N to 8N is typical:
  for N = 2048, cap = 8192 means 2 × 8192 floats = 64 KB with the mirror.
-->


# The Sliding Window

## Frame Length and Resolution

<!--
  Link to the Index of Terms in the previous article: the frame duration IS T, so T = N / fs and Δf = 1/T = fs/N.
  Better frequency resolution costs time resolution.

  Table at fs = 48 kHz:
    N      Δf (Hz)    frame duration (ms)
    512    93.75      10.7
    1024   46.88      21.3
    2048   23.44      42.7
    4096   11.72      85.3
-->

## Hop Size and Overlap

<!--
  Frame t covers samples [t·hop, t·hop + N). Overlap = N - hop. Update rate = fs / hop.
  Include the overlapping-frames diagram.
  Pick a hop so the update rate is a bit above the display rate: 48000 / 512 ≈ 94 spectra per second.
-->

<iframe
  src="./content/misc_math/FFT_Audio/sliding_window.html"
  width="100%"
  height="600"
  scrolling="no"
  loading="lazy"
  title="Sliding Window over the Ring Buffer"
  style="display:block;width:100%;border:none;overflow:hidden;border-radius:12px;margin:20px 0;">
</iframe>

## The Real-Time Budget

<!--
  Two separate budgets; do not mix them up:
    1. Frame duration N/fs: sets frequency resolution and latency.
    2. Processing deadline: each hop must be processed in less than hop/fs seconds, or the backlog grows forever.
  An FFT at N = 2048 takes microseconds, so the budget is spent mostly on drawing, not on DSP.
-->

## Spectral Leakage and Windowing

<!--
  The payoff for the teaser in Testing the FFT.
  Link to "Periodic Functions" in the Fourier article: the DFT treats a frame as one period of a periodic extension.
  If the frame does not hold a whole number of cycles, the copies meet at a jump, and that jump puts energy into every bin.
  A Hann window tapers both edges to zero, so the copies join smoothly.
  Figure: the same sine with no window and with a Hann window, in both the time domain and the spectrum.
  Mention the trade-off: a wider main lobe and much lower side lobes.
-->

```c
// precomputed once, like the twiddles
for (int i = 0; i < N; i++)
    win[i] = 0.5f - 0.5f * cosf(2.0f * (float)M_PI * i / (N - 1));
```

<iframe
  src="./content/misc_math/FFT_Audio/spectral_leakage.html"
  width="100%"
  height="800"
  scrolling="no"
  loading="lazy"
  title="Spectral Leakage and Windowing"
  style="display:block;width:100%;border:none;overflow:hidden;border-radius:12px;margin:20px 0;">
</iframe>

## The Analysis Loop

<!--
  Peek N, consume hop.
  - Always window a COPY: each sample belongs to N/hop frames, and each frame weights it differently.
  - Falling behind (a window drag, a debugger break): skip ahead, because old spectra are worthless for a live display.
-->

```c
const float *frame;
while ((frame = mr_peek(&ring, N)) != NULL) {
    for (int i = 0; i < N; i++) {                   // the only copy: window into the FFT buffer
        buf[i].re = frame[i] * win[i];
        buf[i].im = 0.0f;
    }
    fft_forward(&plan, buf);
    process_spectrum(buf);                          // next section
    mr_advance(&ring, HOP);
}

// skip ahead if the backlog grows too large
size_t backlog = atomic_load(&ring.head) - atomic_load(&ring.tail);
if (backlog > 4 * N) mr_advance(&ring, backlog - N);
```


# From Complex Numbers to Pixels

## Magnitude and Phase

<!--
  Link to "Analysis equation outputs" in the DFT article: |X[k]| is proportional to amplitude, and atan2(im, re) is the phase.
  The same interpretation, now on live data.
-->

## Only Half the Bins

<!--
  The conjugate-symmetry optimization from the last article, with a practical payoff:
  for real input X[N-k] = conj(X[k]), so only bins 0 .. N/2 are unique. Bin k sits at frequency k · fs / N.
-->

## Normalization and Decibels

<!--
  amplitude = |X[k]| · 2 / (N · window_gain), where window_gain = sum(win) / N (0.5 for Hann).
  dB = 20 · log10(amplitude + ε). The ε avoids log(0).
  The dB floor ties back to the bit-depth section (about -96 dB for 16-bit).
-->

```c
for (int k = 0; k <= N/2; k++) {
    float re = buf[k].re, im = buf[k].im;
    float mag = sqrtf(re*re + im*im) * 2.0f / (N * win_gain);
    db[k]    = 20.0f * log10f(mag + 1e-12f);
    phase[k] = atan2f(im, re);
}
```

## Mapping to the Screen

<!--
  Make the point explicitly: x is NOT the real part and y is NOT the imaginary part.
  x = the bin's frequency on a log axis; y = dB clamped to [DB_MIN, DB_MAX], flipped because screen y grows downward.
  A log axis bunches the high bins together: group them into log-spaced bands (e.g. 1/3 octave).
-->

```c
float f   = k * fs / N;
float x01 = log10f(f / F_MIN) / log10f(F_MAX / F_MIN);
float y01 = fminf(fmaxf((db[k] - DB_MIN) / (DB_MAX - DB_MIN), 0.0f), 1.0f);
float px  = x01 * width;
float py  = height - y01 * height;
```

## Smoothing

<!-- Fast attack, slow decay, so peaks jump up immediately and fall back gently. Show the flicker without it. -->

```c
smooth[k] = (db[k] > smooth[k]) ? db[k] : 0.85f * smooth[k] + 0.15f * db[k];
```

## The Rubber Band Visualization

<!--
  The payoff promised in the DFT article: plot each X[k] as a point in the complex plane and connect k = 0 .. N/2 with a line.
  - Angle = phase, radius = magnitude. Map the radius through dB, otherwise one loud bin squashes everything else to the origin:
        r = clamp((db[k] - DB_MIN) / (DB_MAX - DB_MIN), 0, 1) · R_max
  - Problem: phase is measured relative to each frame's START. As the window slides, a steady tone's phase advances
    by 2π · f · hop / fs per frame, so the band spins.
  - Fix (optional, and worth a figure): rotate each bin by e^{+i 2π k · (t·hop) / N} to refer every phase to absolute time.
    Bin-centred tones then stand still; off-bin tones drift slowly, which visibly shows "how far from the bin centre" they are.
  - Compare: silence (a tight tangle near the origin), a whistle (one long spoke), speech and music (the band stretching and snapping).
-->

```c
// TODO: polyline through (r_k cos φ_k, r_k sin φ_k) for k = 0 .. N/2
```

<iframe
  src="./content/misc_math/FFT_Audio/rubber_band.html"
  width="100%"
  height="800"
  scrolling="no"
  loading="lazy"
  title="Rubber Band Spectrum Visualization"
  style="display:block;width:100%;border:none;overflow:hidden;border-radius:12px;margin:20px 0;">
</iframe>


# Putting It All Together

<!--
  - Startup: compute the plan (twiddles, bitrev), the window and the ring buffer, then start miniaudio.
  - Main loop: drain the ring (analysis loop), smooth, draw (raylib / SDL), repeat.
  - Diagram of the two threads: the audio callback writes head; the main loop reads tail.
  - Shutdown: ma_device_uninit, then free.
  - Link to the full source.
-->

```c
// TODO: main()
```


# Filtering

<!--
  Placeholder / next part: apply a gain mask in the frequency domain, run the IFFT, overlap-add (COLA windows),
  then push the result to an output ring buffer feeding a playback callback.
  Mention latency, and when you would use time-domain biquads instead.
-->


# Conclusion

<!--
  Recap the pipeline from the diagram. Which hyperparameters mattered (fs, N, hop, window) and what each one traded off.
  Tease the next application.
-->

# Audio Visualization and Filtering


# Image Compression using FFT



# FFT and Convolution for Image Processing






# Audio Filtering


# Data Compression
The second application will be data compression shown by comparing it to SVD and image compression.

# Convolution
The last application will be using FT for convolution.


