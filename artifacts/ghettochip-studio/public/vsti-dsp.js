(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.GhettochipVstiDsp = factory();
    }
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    function renderVstiPcm(pcm, settings = {}) {
        const drive = Math.max(0, Math.min(1, Number(settings.drive) || 0));
        const crush = Math.max(0, Math.min(1, Number(settings.crush) || 0));
        const chorus = Math.max(0, Math.min(1, Number(settings.chorus) || 0));
        const mix = Math.max(0, Math.min(1, Number(settings.mix) || 0));
        if (!(drive || crush || chorus || mix)) return pcm;

        const output = new Float32Array(pcm.length);
        const levels = Math.max(2, Math.round(2 ** (8 - crush * 6)));
        const delayFrames = Math.max(1, Math.round(0.0025 * 32000));
        for (let index = 0; index < pcm.length; index += 1) {
            const input = pcm[index] || 0;
            const driven = drive
                ? Math.tanh(input * (1 + drive * 8)) /
                  Math.tanh(1 + drive * 8)
                : input;
            const crushed = crush
                ? Math.round(driven * levels) / levels
                : driven;
            const delayedIndex = Math.max(
                0,
                index -
                    delayFrames -
                    Math.round(
                        Math.sin(index * 0.00075) *
                            chorus *
                            delayFrames *
                            0.7,
                    ),
            );
            const chorused = chorus
                ? (crushed + (pcm[delayedIndex] || 0) * chorus * 0.55) /
                  (1 + chorus * 0.55)
                : crushed;
            output[index] = Math.max(
                -1,
                Math.min(1, input * (1 - mix) + chorused * mix),
            );
        }
        return output;
    }

    return { renderVstiPcm };
});