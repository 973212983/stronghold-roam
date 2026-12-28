// Reads the game's data tables: FlatBuffers, whose bytes don't say what they hold; the schema (.fbs) does. A schema of
// another client version would read nonsense, so every offset is checked and a table that doesn't fit is refused.
import type { Json } from "./json.ts";

interface Field {
	readonly name: string;
	readonly type: string;
	readonly many: boolean;
}
interface Names {
	readonly base: string;
	readonly names: ReadonlyMap<number, string>;
}
export interface Schema {
	readonly tables: ReadonlyMap<string, readonly Field[]>;
	readonly enums: ReadonlyMap<string, Names>;
	readonly root: string;
}

const SIZES: Readonly<Record<string, number>> = {
	bool: 1,
	byte: 1,
	ubyte: 1,
	short: 2,
	ushort: 2,
	int: 4,
	uint: 4,
	float: 4,
	long: 8,
	ulong: 8,
	double: 8,
};

export function parseSchema(source: string): Schema {
	const tables = new Map<string, readonly Field[]>();
	const enums = new Map<string, Names>();
	const code = source.replace(/\/\/[^\n]*/g, "");
	for (const [, name, body] of code.matchAll(/\btable\s+(\w+)\s*\{([^}]*)\}/g))
		tables.set(
			name!,
			[...body!.matchAll(/(\w+)\s*:\s*(\[?)\s*(\w+)/g)].map(([, field, many, type]) => ({
				name: field!,
				type: type!,
				many: many === "[",
			})),
		);
	for (const [, name, base, body] of code.matchAll(/\benum\s+(\w+)\s*:\s*(\w+)\s*\{([^}]*)\}/g)) {
		const names = new Map<number, string>();
		let next = 0;
		for (const [, label, value] of body!.matchAll(/(\w+)\s*(?:=\s*(-?\d+))?/g)) {
			if (value !== undefined) next = Number(value);
			names.set(next++, label!);
		}
		enums.set(name!, { base: base!, names });
	}
	const root = /\broot_type\s+(\w+)/.exec(code)?.[1];
	if (root === undefined || !tables.has(root)) throw new Error("a schema without a root");
	return { tables, enums, root };
}

/** The data doesn't fit the schema: the game changed the table's shape. */
export class Mismatch extends Error {}

/** A dictionary is stored as a list of key and value. */
const isDictionary = (type: string, fields: readonly Field[]) =>
	type.startsWith("dict__") && fields.length === 2 && fields[0]!.name === "key" && fields[1]!.name === "value";

/** What a field left out of the data holds. */
function absent(schema: Schema, { type, many }: Field): Json {
	if (many || type === "string" || schema.tables.has(type)) return null;
	if (type === "bool") return false;
	return schema.enums.get(type)?.names.get(0) ?? 0;
}

/** `time` maps every long number: the game keeps its times in them. */
export function decode(schema: Schema, data: Buffer, time: (seconds: number) => number = (seconds) => seconds): Json {
	const texts = new Map<number, string>();
	const check = (fits: boolean) => {
		if (!fits) throw new Mismatch("the data doesn't fit the schema");
	};
	const scalar = (type: string, at: number): Json => {
		switch (type) {
			case "bool":
				return data.readUInt8(at) !== 0;
			case "ubyte":
				return data.readUInt8(at);
			case "byte":
				return data.readInt8(at);
			case "short":
				return data.readInt16LE(at);
			case "ushort":
				return data.readUInt16LE(at);
			case "int":
				return data.readInt32LE(at);
			case "uint":
				return data.readUInt32LE(at);
			// Seven digits: what the game's designers typed, without the noise of a 32-bit float.
			case "float":
				return Number(data.readFloatLE(at).toPrecision(7));
			case "double":
				return data.readDoubleLE(at);
			case "long":
				return time(Number(data.readBigInt64LE(at)));
			case "ulong":
				return Number(data.readBigUInt64LE(at));
		}
		const names = schema.enums.get(type);
		if (names === undefined) throw new Error(`a schema with an unknown type: ${type}`);
		const value = scalar(names.base, at) as number;
		return names.names.get(value) ?? value;
	};
	const string = (at: number): string => {
		const known = texts.get(at);
		if (known !== undefined) return known;
		const length = data.readUInt32LE(at);
		check(at + 4 + length <= data.length);
		const value = data.toString("utf8", at + 4, at + 4 + length);
		texts.set(at, value);
		return value;
	};
	const follow = (at: number) => {
		const to = at + data.readUInt32LE(at);
		check(to > at && to + 4 <= data.length);
		return to;
	};
	const table = (type: string, at: number): { readonly [key: string]: Json } => {
		const fields = schema.tables.get(type)!;
		const shape = at - data.readInt32LE(at);
		check(shape >= 0 && shape + 4 <= data.length);
		const size = data.readUInt16LE(shape);
		const length = data.readUInt16LE(shape + 2);
		const slots = size / 2 - 2;
		// More fields than the schema knows: it is older than the data, and what it reads may be shifted.
		check(size >= 4 && size % 2 === 0 && shape + size <= data.length && slots <= fields.length);
		const made: Record<string, Json> = {};
		fields.forEach((field, i) => {
			const offset = i < slots ? data.readUInt16LE(shape + 4 + i * 2) : 0;
			if (offset === 0) {
				made[field.name] = absent(schema, field);
				return;
			}
			check(offset < length);
			const place = at + offset;
			made[field.name] = field.many
				? many(field.type, follow(place))
				: field.type === "string"
					? string(follow(place))
					: schema.tables.has(field.type)
						? table(field.type, follow(place))
						: scalar(field.type, place);
		});
		return made;
	};
	const many = (type: string, at: number): Json => {
		const length = data.readUInt32LE(at);
		const size = SIZES[type] ?? SIZES[schema.enums.get(type)?.base ?? ""];
		check(at + 4 + length * (size ?? 4) <= data.length);
		const place = (i: number) => at + 4 + i * (size ?? 4);
		if (size !== undefined) return Array.from({ length }, (_, i) => scalar(type, place(i)));
		if (type === "string") return Array.from({ length }, (_, i) => string(follow(place(i))));
		const rows = Array.from({ length }, (_, i) => table(type, follow(place(i))));
		if (!isDictionary(type, schema.tables.get(type)!)) return rows;
		return Object.fromEntries(rows.map(({ key, value }) => [String(key), value!]));
	};
	try {
		return table(schema.root, follow(0));
	} catch (error) {
		if (error instanceof RangeError) throw new Mismatch("the data doesn't fit the schema");
		throw error;
	}
}
