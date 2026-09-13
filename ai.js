/* AI tagging: sends a photo to Claude and returns suggested item details.
 * Uses the official Anthropic TypeScript SDK, loaded on demand from a CDN, and the
 * Messages API structured-output format so the reply is always valid JSON.
 * The API key is provided by the user and sent only to api.anthropic.com.
 */
const AITagger = (() => {
  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@0.125.0/+esm';
  const MODELS = [
    ['claude-opus-5', 'Claude Opus 5 (recommended)'],
    ['claude-sonnet-5', 'Claude Sonnet 5 (faster, cheaper)'],
    ['claude-haiku-4-5', 'Claude Haiku 4.5 (cheapest)'],
  ];
  const DEFAULT_MODEL = 'claude-opus-5';
  let sdkPromise = null;

  function loadSdk() {
    if (!sdkPromise) {
      sdkPromise = import(SDK_URL).then((m) => m.default || m.Anthropic).catch((err) => {
        sdkPromise = null;
        throw new Error('Could not load the Claude SDK. Check your connection.');
      });
    }
    return sdkPromise;
  }

  /** Downscale to JPEG so the request stays small; returns base64 without the data: prefix. */
  function toJpegBase64(blob, max = 900) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); // flatten transparency
        ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read image')); };
      img.src = url;
    });
  }

  function buildSchema({ categories, colors, seasons }) {
    return {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'category', 'subcategory', 'color', 'seasons', 'tags', 'brand', 'notes'],
      properties: {
        name: { type: 'string', description: 'Short descriptive name, e.g. "Blue linen shirt"' },
        category: { type: 'string', enum: categories },
        subcategory: { type: 'string', description: 'One of the allowed types for the chosen category' },
        color: { type: 'string', enum: colors, description: 'Dominant colour' },
        seasons: { type: 'array', items: { type: 'string', enum: seasons } },
        tags: { type: 'array', items: { type: 'string' }, description: 'Up to 4 lowercase style tags, e.g. casual, work, formal, sporty' },
        brand: { type: 'string', description: 'Brand if a label or logo is visible, otherwise empty string' },
        notes: { type: 'string', description: 'One short sentence on material, pattern, or fit. Empty if nothing notable.' },
      },
    };
  }

  function friendlyError(Anthropic, err) {
    if (Anthropic && err instanceof Anthropic.AuthenticationError) return new Error('Claude rejected the API key. Check it in Settings.');
    if (Anthropic && err instanceof Anthropic.PermissionDeniedError) return new Error('This API key is not allowed to use that model.');
    if (Anthropic && err instanceof Anthropic.RateLimitError) return new Error('Rate limited by Claude. Try again in a moment.');
    if (Anthropic && err instanceof Anthropic.BadRequestError) return new Error('Claude rejected the request: ' + err.message);
    if (Anthropic && err instanceof Anthropic.APIConnectionError) return new Error('Could not reach Claude. Check your connection.');
    if (Anthropic && err instanceof Anthropic.APIError) return new Error(`Claude error ${err.status}: ${err.message}`);
    return err instanceof Error ? err : new Error(String(err));
  }

  /**
   * @param {Object} opts
   * @param {Blob} opts.blob                 photo of the item
   * @param {string} opts.apiKey
   * @param {string} [opts.model]
   * @param {Object<string,string[]>} opts.categories  category -> allowed subcategories
   * @param {string[]} opts.colors
   * @param {string[]} opts.seasons
   */
  async function suggest({ blob, apiKey, model = DEFAULT_MODEL, categories, colors, seasons }) {
    if (!apiKey) throw new Error('Add your Claude API key in Settings first.');
    const Anthropic = await loadSdk();
    const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 1, timeout: 60000 });
    const data = await toJpegBase64(blob);
    const categoryNames = Object.keys(categories);
    const typeList = categoryNames.map((c) => `${c}: ${categories[c].join(', ')}`).join('\n');

    const params = {
      model,
      max_tokens: 4000,
      system: 'You catalogue clothing for a personal wardrobe app. Look at the photo of a single garment or accessory and describe it accurately and concisely. Use British English spelling.',
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
          { type: 'text', text: `Identify this item.\n\nAllowed categories and their types:\n${typeList}\n\nAllowed colours: ${colors.join(', ')}.\nSeasons: ${seasons.join(', ')} (choose all that suit the item).\nGive up to 4 tags. Leave brand empty unless a label or logo is clearly visible.` },
        ],
      }],
      output_config: { format: { type: 'json_schema', schema: buildSchema({ categories: categoryNames, colors, seasons }) } },
    };
    // Effort is supported on the Opus and Sonnet 5 family; simple classification only needs low.
    if (!/haiku/.test(model)) params.output_config.effort = 'low';

    let response;
    try {
      response = await client.messages.create(params);
    } catch (err) {
      throw friendlyError(Anthropic, err);
    }
    if (response.stop_reason === 'refusal') throw new Error('Claude declined to describe this photo.');
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    let parsed;
    try { parsed = JSON.parse(text); } catch { throw new Error('Claude returned an unexpected reply.'); }

    // Normalise against the allowed lists.
    const category = categoryNames.includes(parsed.category) ? parsed.category : 'Other';
    const subs = categories[category] || [];
    const subcategory = subs.includes(parsed.subcategory) ? parsed.subcategory : (subs.find((s) => s.toLowerCase() === String(parsed.subcategory || '').toLowerCase()) || '');
    return {
      name: String(parsed.name || '').trim().slice(0, 80),
      category,
      subcategory,
      color: colors.includes(parsed.color) ? parsed.color : '',
      seasons: (parsed.seasons || []).filter((s) => seasons.includes(s)),
      tags: (parsed.tags || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 4),
      brand: String(parsed.brand || '').trim().slice(0, 40),
      notes: String(parsed.notes || '').trim().slice(0, 200),
      model: response.model,
    };
  }

  return { suggest, MODELS, DEFAULT_MODEL };
})();
