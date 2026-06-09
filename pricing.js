// pricing.js — SINGLE source of truth for models, prices, and cost estimates.
// Works in BOTH Node (require) and the browser (<script> -> window.PRICING / window.estimateCost),
// so the cost table and the live estimate can never disagree.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const api = factory();
    root.PRICING = api.PRICING;
    root.estimateCost = api.estimateCost;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const PRICING = {
    ask: {
      label: 'Ask',
      defaultModel: 'gemini-2.5-flash',
      // Per-question estimate assumes ~1000 input + ~500 output tokens.
      estInputTokens: 1000,
      estOutputTokens: 500,
      models: [
        { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', inPerM: 0.30, outPerM: 2.50 },
        { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', inPerM: 1.25, outPerM: 10.00 },
        { id: 'gemini-3.1-flash-lite', name: 'Gemini 3.1 Flash-Lite', inPerM: 0.25, outPerM: 1.50 },
      ],
    },
    image: {
      label: 'Image',
      defaultModel: 'imagen-4.0-fast-generate-001',
      numberOfImages: 1,
      models: [
        { id: 'imagen-4.0-fast-generate-001', name: 'Imagen 4 Fast', perImage: 0.02 },
        { id: 'imagen-4.0-generate-001', name: 'Imagen 4 Standard', perImage: 0.04 },
        { id: 'imagen-4.0-ultra-generate-001', name: 'Imagen 4 Ultra', perImage: 0.06 },
      ],
    },
    video: {
      label: 'Video',
      defaultModel: 'veo-3.1-fast-generate-preview',
      durationSeconds: 8,
      models: [
        { id: 'veo-3.1-lite-generate-preview', name: 'Veo 3.1 Lite', perSecond: 0.05 },
        { id: 'veo-3.1-fast-generate-preview', name: 'Veo 3.1 Fast', perSecond: 0.15 },
        { id: 'veo-3.1-generate-preview', name: 'Veo 3.1 Standard', perSecond: 0.40 },
      ],
    },
  };

  function findModel(mode, modelId) {
    const m = PRICING[mode];
    if (!m) return null;
    return m.models.find((x) => x.id === modelId) || null;
  }

  // estimateCost(mode, modelId, opts) -> number (USD)
  function estimateCost(mode, modelId, opts) {
    opts = opts || {};
    const model = findModel(mode, modelId);
    if (!model) return 0;
    if (mode === 'ask') {
      const inTok = opts.inputTokens != null ? opts.inputTokens : PRICING.ask.estInputTokens;
      const outTok = opts.outputTokens != null ? opts.outputTokens : PRICING.ask.estOutputTokens;
      return (inTok / 1e6) * model.inPerM + (outTok / 1e6) * model.outPerM;
    }
    if (mode === 'image') {
      const n = opts.numberOfImages != null ? opts.numberOfImages : PRICING.image.numberOfImages;
      return model.perImage * n;
    }
    if (mode === 'video') {
      const secs = opts.durationSeconds != null ? opts.durationSeconds : PRICING.video.durationSeconds;
      return model.perSecond * secs;
    }
    return 0;
  }

  return { PRICING: PRICING, estimateCost: estimateCost };
});
