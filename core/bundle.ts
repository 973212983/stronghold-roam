// The game's downloads: a zip holding one file, which is a Unity bundle (UnityFS) of text assets, or a bare table.
import { inflateRawSync } from "node:zlib";

/** The one file of a zip archive. */
export function unzipOne(zip: Buffer): Buffer {
	let end = zip.length - 22;
	while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
	if (end < 0) throw new Error("not a zip archive");
	const entry = zip.readUInt32LE(end + 16);
	if (zip.readUInt32LE(entry) !== 0x02014b50) throw new Error("a damaged zip archive");
	const method = zip.readUInt16LE(entry + 10);
	const local = zip.readUInt32LE(entry + 42);
	const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
	const body = zip.subarray(start, start + zip.readUInt32LE(entry + 20));
	if (method === 0) return body;
	if (method === 8) return inflateRawSync(body);
	throw new Error(`a zip archive packed with method ${method}`);
}

/** An LZ4 block. `swapped` is the game's own kind: a token's halves and an offset's bytes change places. */
export function unLz4(from: Buffer, size: number, swapped: boolean): Buffer {
	const to = Buffer.allocUnsafe(size);
	let at = 0;
	let out = 0;
	const whole = (start: number) => {
		let length = start;
		if (start === 15)
			for (let byte = 255; byte === 255; length += byte) {
				byte = from.readUInt8(at);
				at++;
			}
		return length;
	};
	while (at < from.length) {
		const token = from.readUInt8(at++);
		const literals = whole(swapped ? token & 15 : token >> 4);
		if (at + literals > from.length || out + literals > size) throw new Error("a damaged LZ4 block");
		from.copy(to, out, at, at + literals);
		at += literals;
		out += literals;
		if (at >= from.length) break;
		const offset = swapped ? from.readUInt16BE(at) : from.readUInt16LE(at);
		at += 2;
		const length = whole(swapped ? token >> 4 : token & 15) + 4;
		if (offset === 0 || offset > out || out + length > size) throw new Error("a damaged LZ4 block");
		// Byte by byte: a match may overlap what it writes.
		for (let i = 0; i < length; i++, out++) to[out] = to[out - offset]!;
	}
	if (out !== size) throw new Error(`an LZ4 block of ${out} bytes instead of ${size}`);
	return to;
}

function unpack(data: Buffer, size: number, method: number): Buffer {
	if (method === 0) return data;
	if (method === 2 || method === 3) return unLz4(data, size, false);
	if (method === 4) return unLz4(data, size, true);
	throw new Error(`a bundle packed with method ${method}`);
}

class Reader {
	at = 0;
	readonly data: Buffer;
	/** Whether numbers are big-endian. */
	big: boolean;
	constructor(data: Buffer, big: boolean) {
		this.data = data;
		this.big = big;
	}
	skip(length: number): void {
		this.at += length;
	}
	align(to: number): void {
		this.at = Math.ceil(this.at / to) * to;
	}
	u8(): number {
		return this.data.readUInt8(this.at++);
	}
	u16(): number {
		const value = this.big ? this.data.readUInt16BE(this.at) : this.data.readUInt16LE(this.at);
		this.skip(2);
		return value;
	}
	i32(): number {
		const value = this.big ? this.data.readInt32BE(this.at) : this.data.readInt32LE(this.at);
		this.skip(4);
		return value;
	}
	i64(): bigint {
		const value = this.big ? this.data.readBigInt64BE(this.at) : this.data.readBigInt64LE(this.at);
		this.skip(8);
		return value;
	}
	/** Text up to its zero byte. */
	word(): string {
		const end = this.data.indexOf(0, this.at);
		const value = this.data.toString("utf8", this.at, end);
		this.at = end + 1;
		return value;
	}
	bytes(length: number): Buffer {
		if (length < 0 || this.at + length > this.data.length) throw new Error("a bundle that ends too soon");
		const value = this.data.subarray(this.at, this.at + length);
		this.skip(length);
		return value;
	}
	/** Bytes behind their length, padded to four. */
	block(): Buffer {
		const value = this.bytes(this.i32());
		this.align(4);
		return value;
	}
}

export interface TextAsset {
	readonly name: string;
	/** The path the game finds it by, below `dyn/`. */
	readonly path: string | undefined;
	readonly data: Buffer;
}

/** Every text asset of a Unity bundle. */
export function textAssets(file: Buffer): TextAsset[] {
	const head = new Reader(file, true);
	if (head.word() !== "UnityFS") throw new Error("not a Unity bundle");
	const format = head.i32();
	head.word();
	head.word();
	head.i64();
	const packed = head.i32();
	const size = head.i32();
	const flags = head.i32();
	if (format >= 7) head.align(16);
	const atEnd = (flags & 0x80) !== 0;
	const info = new Reader(
		unpack(atEnd ? file.subarray(file.length - packed) : head.bytes(packed), size, flags & 63),
		true,
	);
	if ((flags & 0x200) !== 0) head.align(16);
	info.skip(16);
	const blocks = Array.from({ length: info.i32() }, () => ({
		size: info.i32(),
		packed: info.i32(),
		flags: info.u16(),
	}));
	const files = Array.from({ length: info.i32() }, () => {
		const start = Number(info.i64());
		const length = Number(info.i64());
		info.i32();
		return { start, length, name: info.word() };
	});
	const data = Buffer.concat(blocks.map((block) => unpack(head.bytes(block.packed), block.size, block.flags & 63)));
	return files
		.filter(({ name }) => !/\.res(?:s|ource)?$/i.test(name))
		.flatMap(({ start, length }) => assetsOf(data.subarray(start, start + length)));
}

const TEXT_ASSET = 49;
const SCRIPT = 114;
const ASSET_BUNDLE = 142;

/** The text assets of one serialized file (format 22 and the ones before it, back to 17). */
function assetsOf(file: Buffer): TextAsset[] {
	const read = new Reader(file, true);
	read.skip(8);
	const format = read.i32();
	let dataStart = read.i32();
	const big = read.u8() !== 0;
	read.skip(3);
	if (format >= 22) {
		read.skip(12);
		dataStart = Number(read.i64());
		read.skip(8);
	}
	read.big = big;
	read.word();
	read.i32();
	const described = read.u8() !== 0;
	const classes = Array.from({ length: read.i32() }, () => {
		const id = read.i32();
		read.skip(3);
		read.skip(id === SCRIPT || id < 0 ? 32 : 16);
		if (described) {
			const nodes = read.i32();
			const words = read.i32();
			read.skip(nodes * (format >= 19 ? 32 : 24) + words);
			if (format >= 21) read.skip(read.i32() * 4);
		}
		return id;
	});
	const objects = Array.from({ length: read.i32() }, () => {
		read.align(4);
		const id = read.i64();
		const start = dataStart + (format >= 22 ? Number(read.i64()) : read.i32());
		const length = read.i32();
		return { id, type: classes[read.i32()], body: () => new Reader(file.subarray(start, start + length), big) };
	});
	const paths = new Map<bigint, string>();
	for (const { type, body } of objects) {
		if (type !== ASSET_BUNDLE) continue;
		const bundle = body();
		bundle.block();
		bundle.skip(bundle.i32() * 12);
		for (let left = bundle.i32(); left > 0; left--) {
			const path = bundle.block().toString("utf8");
			bundle.skip(12);
			paths.set(bundle.i64(), path);
		}
	}
	return objects
		.filter(({ type }) => type === TEXT_ASSET)
		.map(({ id, body }) => {
			const asset = body();
			return { name: asset.block().toString("utf8"), path: paths.get(id), data: asset.block() };
		});
}
