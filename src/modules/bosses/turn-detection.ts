import {z} from "zod";
export const turnDetectionSchema=z.object({threshold:z.number().min(0).max(1),prefix_padding_ms:z.number().int().min(0).max(2000),silence_duration_ms:z.number().int().min(500).max(5000)}).strict();
// Local supported policy bounds; the provider PATCH and GET are required for actual acceptance.
export type TurnDetection=z.infer<typeof turnDetectionSchema>;
export function sameTurnDetection(value:unknown,wanted:TurnDetection){const actual=turnDetectionSchema.safeParse(value);return actual.success&&actual.data.threshold===wanted.threshold&&actual.data.prefix_padding_ms===wanted.prefix_padding_ms&&actual.data.silence_duration_ms===wanted.silence_duration_ms;}
export function effectiveChannelSettings(base:{providerSettings?:Record<string,unknown>;useWebSearch?:boolean},channel:unknown){const c=channel&&typeof channel==="object"?channel as {providerSettings?:Record<string,unknown>|null;useWebSearch?:boolean|null}:null;return {settings:{...base.providerSettings,...(c?.providerSettings??{})},search:c?.useWebSearch??base.useWebSearch};}
