import { defineAgent } from '@kernova/framework';
import { describePicture, pictureOk } from '../lib/look';

/** Vesper's eyes: describes a picture someone sent, for the Vesper agent to answer from */
export default defineAgent({
  name: 'Look',
  description: 'Describes a picture someone sent with their question',
  instructions: 'Describe pictures plainly and exactly.',
  tools: [],
  timeoutMs: 60_000,
  handler: async ctx => {
    const image = ctx.data.image;
    if (!pictureOk(image)) throw new Error('Send a JPEG, PNG or WebP picture as a data URI, under 900 KB');
    const models = (process.env.VESPER_VISION_MODELS ?? 'free:vision').split(',').map(m => m.trim()).filter(Boolean);
    return describePicture(image, ctx.input, ctx.model, models);
  },
});
