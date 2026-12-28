// Connected spots of a grid of cells: where they lie and how full they are.
export interface Blob {
	readonly left: number;
	readonly top: number;
	readonly width: number;
	readonly height: number;
	/** How many of its cells are set. */
	readonly cells: number;
}

/** The connected spots of `set` (a cell is set when it is `1`; this uses it up). Corners connect. */
export function blobs(set: Uint8Array, across: number, reachX = 1, reachY = 1): Blob[] {
	const down = set.length / across;
	const found: Blob[] = [];
	const stack: number[] = [];
	for (let start = 0; start < set.length; start++) {
		if (set[start] !== 1) continue;
		let left = across;
		let right = 0;
		let top = down;
		let bottom = 0;
		let cells = 0;
		stack.push(start);
		set[start] = 2;
		while (stack.length > 0) {
			const at = stack.pop()!;
			const x = at % across;
			const y = (at - x) / across;
			cells++;
			if (x < left) left = x;
			if (x > right) right = x;
			if (y < top) top = y;
			if (y > bottom) bottom = y;
			for (let v = Math.max(0, y - reachY); v <= Math.min(down - 1, y + reachY); v++)
				for (let u = Math.max(0, x - reachX); u <= Math.min(across - 1, x + reachX); u++) {
					const to = v * across + u;
					if (set[to] !== 1) continue;
					set[to] = 2;
					stack.push(to);
				}
		}
		found.push({ left, top, width: right - left + 1, height: bottom - top + 1, cells });
	}
	return found;
}
