export interface RatingInputController {
	getValue(): number | null;
	setValue(value: number | null): void;
}

interface RatingInputOptions {
	initial: number | null;
	/** The configured maximum rating — determines star count and clamps
	 * the top of the last (possibly partial) star. */
	max: number;
	onChange: (value: number | null) => void;
}

/**
 * A click-to-rate star row with half-star increments, up to a
 * caller-supplied maximum. Each star slot has a muted background glyph
 * plus a colored foreground glyph clipped to 0/50/100% width (via an
 * overflow-hidden wrapper) to show empty/half/full state. Clicking the
 * left half of a slot sets a half-star value; the right half sets a
 * full-star value. Hovering previews the value without committing it.
 *
 * One visual star per whole point of `max` (e.g. max=10 renders 10 stars);
 * a non-integer max (e.g. 6.5) rounds up to 7 stars with the last star's
 * clickable value clamped so it can't exceed the configured max.
 */
export function createRatingInput(container: HTMLElement, opts: RatingInputOptions): RatingInputController {
	let value = opts.initial;
	const starCount = Math.max(1, Math.ceil(opts.max));

	const wrap = container.createDiv({ cls: "cinevault-rating-input" });
	const starsEl = wrap.createDiv({ cls: "cinevault-rating-stars" });
	const clearBtn = wrap.createEl("button", { text: "Clear", cls: "cinevault-rating-clear" });
	clearBtn.type = "button";

	const fillWraps: HTMLElement[] = [];

	for (let i = 0; i < starCount; i++) {
		const star = starsEl.createDiv({ cls: "cinevault-star" });
		star.createSpan({ text: "★", cls: "cinevault-star-bg" });
		const fillWrap = star.createSpan({ cls: "cinevault-star-fill-wrap" });
		fillWrap.createSpan({ text: "★", cls: "cinevault-star-fill" });
		fillWraps.push(fillWrap);

		star.addEventListener("mousemove", (evt) => paint(previewValue(star, i, evt)));
		star.addEventListener("mouseleave", () => paint(value));
		star.addEventListener("click", (evt) => {
			value = previewValue(star, i, evt);
			paint(value);
			opts.onChange(value);
		});
	}

	clearBtn.addEventListener("click", () => {
		value = null;
		paint(value);
		opts.onChange(null);
	});

	function previewValue(starEl: HTMLElement, index: number, evt: MouseEvent): number {
		const rect = starEl.getBoundingClientRect();
		const fraction = rect.width > 0 ? (evt.clientX - rect.left) / rect.width : 1;
		const raw = fraction <= 0.5 ? index + 0.5 : index + 1;
		return Math.min(raw, opts.max);
	}

	function paint(current: number | null): void {
		const base = current ?? 0;
		fillWraps.forEach((fillWrap, i) => {
			const amount = Math.max(0, Math.min(1, base - i));
			fillWrap.setCssProps({ "--cinevault-star-fill": `${amount * 100}%` });
		});
	}

	paint(value);

	return {
		getValue: () => value,
		setValue: (v) => {
			value = v;
			paint(value);
		},
	};
}
