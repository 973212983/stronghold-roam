// PNG files as plain pixels and back, with nothing but zlib: what the game's pictures come as, and what the page gets.
import { crc32, deflateSync, inflateSync } from "node:zlib";
import type { Pixels } from "../read/pixels.ts";

const HEAD = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** The most pixels a picture of the game may have: a broken file must not fill the memory. */
const PIXELS_MAX = 4096 * 4096;

/** A picture's pixels; throws for a file this can't read (interlaced, or 16 bits a colour). */
export function readPng(file: Buffer): Pixels {
	if (!file.subarray(0, 8).equals(HEAD)) throw new Error("not a PNG file");
	let head: Buffer | undefined;
	let palette: Buffer | undefined;
	let solid: Buffer | undefined;
	const parts: Buffer[] = [];
	for (let at = 8; at + 12 <= file.length; ) {
		const size = file.readUInt32BE(at);
		const kind = file.toString("latin1", at + 4, at + 8);
		const body = file.subarray(at + 8, at + 8 + size);
		if (kind === "IHDR") head = body;
		else if (kind === "PLTE") palette = body;
		else if (kind === "tRNS") solid = body;
		else if (kind === "IDAT") parts.push(body);
		at += 12 + size;
	}
	if (head === undefined || head.length < 13) throw new Error("a PNG file without its head");
	const width = head.readUInt32BE(0);
	const height = head.readUInt32BE(4);
	const depth = head[8]!;
	const type = head[9]!;
	const channels = CHANNELS[type];
	if (channels === undefined || width * height > PIXELS_MAX || head[12] !== 0 || (depth !== 8 && type !== 3))
		throw new Error(`a PNG file of a kind not read here (type ${type}, ${depth} bits)`);
	const stride = Math.ceil((width * channels * depth) / 8);
	const raw = inflateSync(Buffer.concat(parts), { maxOutputLength: height * (stride + 1) + 1 });
	if (raw.length < height * (stride + 1)) throw new Error("a PNG file cut short");
	unfilter(raw, height, stride, Math.max(1, (channels * depth) >> 3));
	const data = new Uint8ClampedArray(width * height * 4);
	for (let y = 0; y < height; y++) {
		const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
		for (let x = 0; x < width; x++) {
			const to = (y * width + x) * 4;
			if (type === 6) for (let c = 0; c < 4; c++) data[to + c] = line[x * 4 + c]!;
			else if (type === 3) {
				const entry = (line[(x * depth) >> 3]! >> (8 - depth - ((x * depth) & 7))) & ((1 << depth) - 1);
				for (let c = 0; c < 3; c++) data[to + c] = palette?.[entry * 3 + c] ?? 0;
				data[to + 3] = solid?.[entry] ?? 255;
			} else {
				const colours = type === 2 ? 3 : 1;
				for (let c = 0; c < 3; c++) data[to + c] = line[x * channels + (colours === 3 ? c : 0)]!;
				data[to + 3] = type === 4 ? line[x * 2 + 1]! : 255;
			}
		}
	}
	return { width, height, data };
}

/** Undoes each line's filter, in place. */
function unfilter(raw: Buffer, height: number, stride: number, back: number): void {
	for (let y = 0; y < height; y++) {
		const start = y * (stride + 1);
		const filter = raw[start]!;
		if (filter === 0) continue;
		for (let i = 0; i < stride; i++) {
			const at = start + 1 + i;
			const left = i >= back ? raw[at - back]! : 0;
			const up = y > 0 ? raw[at - stride - 1]! : 0;
			const corner = i >= back && y > 0 ? raw[at - stride - 1 - back]! : 0;
			raw[at] = raw[at]! + predicted(filter, left, up, corner);
		}
	}
}

function predicted(filter: number, left: number, up: number, corner: number): number {
	if (filter === 1) return left;
	if (filter === 2) return up;
	if (filter === 3) return (left + up) >> 1;
	const guess = left + up - corner;
	const a = Math.abs(guess - left);
	const b = Math.abs(guess - up);
	const c = Math.abs(guess - corner);
	return a <= b && a <= c ? left : b <= c ? up : corner;
}

/** The pixels as a PNG file. */
export function writePng({ width, height, data }: Pixels): Buffer {
	const raw = Buffer.alloc(height * (width * 4 + 1));
	for (let y = 0; y < height; y++) {
		// Each line as its difference from the one above: smaller, and as quick to read.
		const start = y * (width * 4 + 1);
		raw[start] = y === 0 ? 0 : 2;
		for (let i = 0; i < width * 4; i++) {
			const at = y * width * 4 + i;
			raw[start + 1 + i] = data[at]! - (y === 0 ? 0 : data[at - width * 4]!);
		}
	}
	const head = Buffer.alloc(13);
	head.writeUInt32BE(width);
	head.writeUInt32BE(height, 4);
	head[8] = 8;
	head[9] = 6;
	const chunk = (kind: string, body: Buffer) => {
		const named = Buffer.concat([Buffer.from(kind, "latin1"), body]);
		const size = Buffer.alloc(4);
		size.writeUInt32BE(body.length);
		const check = Buffer.alloc(4);
		check.writeUInt32BE(crc32(named) >>> 0);
		return Buffer.concat([size, named, check]);
	};
	return Buffer.concat([
		HEAD,
		chunk("IHDR", head),
		chunk("IDAT", deflateSync(raw, { level: 9 })),
		chunk("IEND", Buffer.alloc(0)),
	]);
}

/** The picture made to fit a square of `side`, never larger than it was; its see-through parts keep their edges. */
export function shrunk(p: Pixels, side: number): Pixels {
	const scale = Math.min(1, side / Math.max(p.width, p.height));
	if (scale === 1) return p;
	const width = Math.max(1, Math.round(p.width * scale));
	const height = Math.max(1, Math.round(p.height * scale));
	const data = new Uint8ClampedArray(width * height * 4);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++) {
			const sum = [0, 0, 0, 0];
			let count = 0;
			for (let v = Math.floor((y * p.height) / height); v < Math.ceil(((y + 1) * p.height) / height); v++)
				for (let u = Math.floor((x * p.width) / width); u < Math.ceil(((x + 1) * p.width) / width); u++) {
					const at = (v * p.width + u) * 4;
					const solid = p.data[at + 3]!;
					for (let c = 0; c < 3; c++) sum[c]! += p.data[at + c]! * solid;
					sum[3]! += solid;
					count++;
				}
			const to = (y * width + x) * 4;
			for (let c = 0; c < 3; c++) data[to + c] = sum[3] === 0 ? 0 : sum[c]! / sum[3]!;
			data[to + 3] = sum[3]! / count;
		}
	return { width, height, data };
}
