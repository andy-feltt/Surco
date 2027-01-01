package app.surco;

/** Same hue sampling and contrast limits as web/personalizar.js. */
final class CoverPalette {
    final int accent, wash, shade, tint;

    CoverPalette(int[] pixels, int paper, boolean dark) {
        int tone = tone(pixels);
        double strength = dark ? .46 : .40;
        while (strength > .10) {
            double l = luminance(mix(paper, tone, strength));
            if (dark ? l <= .077 : l >= .50) break;
            strength -= .02;
        }
        wash = mix(paper, tone, strength);
        shade = mix(paper, tone, strength * .50);
        tint = mix(paper, tone, strength * .62);
        int target = dark ? 0xffffffff : 0xff000000;
        double amount = dark ? .18 : .12;
        int ink = mix(tone, target, amount);
        while (amount < 1 && (dark ? luminance(ink) < .54 : luminance(ink) > .068)) {
            amount += .02;
            ink = mix(tone, target, amount);
        }
        accent = ink;
    }

    private static int tone(int[] pixels) {
        double[][] bins = new double[24][4];
        for (int pixel : pixels) {
            if ((pixel >>> 24) < 150) continue;
            int r = (pixel >>> 16) & 255, g = (pixel >>> 8) & 255, b = pixel & 255;
            int top = Math.max(r, Math.max(g,b));
            double range = top - Math.min(r, Math.min(g,b));
            if (top < 41 || range < 21 || range < top * .12) continue;
            double hue = top == r ? (g-b)/range : top == g ? 2+(b-r)/range : 4+(r-g)/range;
            int center = (int)Math.round(hue*4) + 24;
            // Smooth both sides of the boundary, including red at 0/360 degrees.
            for (int offset = -1; offset <= 1; offset++) {
                double[] bin = bins[(center+offset)%24];
                double weight = range * range * top * (offset == 0 ? 1 : .38);
                bin[0] += weight;
                bin[1] += r*weight;
                bin[2] += g*weight;
                bin[3] += b*weight;
            }
        }
        double[] best = bins[0];
        for (double[] bin : bins) if (bin[0] > best[0]) best = bin;
        if (best[0] < 255*255*255*.6) return 0xff989898;
        double peak = Math.max(best[1],Math.max(best[2],best[3]));
        double spread = peak - Math.min(best[1],Math.min(best[2],best[3]));
        double saturation = Math.min(.95, spread / peak * 1.13);
        int color = 0xff;
        for (int k=1; k<=3; k++)
            color = (color<<8) | (int)Math.round(245*(1-saturation*(peak-best[k])/spread));
        return color;
    }

    private static int mix(int from, int to, double amount) {
        int result = 0xff;
        for (int shift=16; shift>=0; shift-=8) {
            int a = (from>>>shift)&255, b = (to>>>shift)&255;
            result = (result<<8) | (int)Math.round(a + (b-a)*amount);
        }
        return result;
    }

    private static double linear(int channel) {
        int v = channel&255;
        return v<=10 ? v/3294.6 : Math.pow((v/255.0+.055)/1.055,2.4);
    }

    private static double luminance(int rgb) {
        return .2126*linear(rgb>>>16) + .7152*linear(rgb>>>8) + .0722*linear(rgb);
    }
}
