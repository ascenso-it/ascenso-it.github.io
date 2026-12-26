import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// One YAML file per product. Text is written in Italian (the source language);
// translations live in src/i18n/catalog/<locale>.json, keyed by the Italian text.
const products = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/products' }),
  schema: z.object({
    family: z.enum(['tubing', 'stoppers', 'sheets', 'tools']),
    order: z.number(),
    featured: z.boolean().default(false),
    name: z.string(),
    summary: z.string().optional(),
    material: z.string().optional(),
    use: z.string().optional(),
    // Working temperature in °C (converted to °F on screen when imperial units are chosen).
    temperature: z.object({ min: z.number(), max: z.number() }).optional(),
    features: z.array(z.string()).default([]),
    howto: z.array(z.string()).default([]),
    related: z.array(z.string()).default([]),
    // Notes for the team, shown only on draft builds.
    todo: z.array(z.string()).default([]),
  }),
});

export const collections = { products };
