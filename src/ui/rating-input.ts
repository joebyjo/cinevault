import { RATING_MAX } from "../data/models";

export interface RatingInputController {
	getValue(): number | null;
	setValue(value: number | null): void;
}

interface RatingInputOptions {
	initial: number | null;
	onChange: (value: number | null) => void;
}

const STAR_COUNT = Math.round(RATING_MAX); // 5

/**
 * A click-to-rate star row with half-star increments. Each star slot has
 * a muted background glyph plus a colored foreground glyph clipped to
 * 0/50/100% width (via an overflow-hidden wrapper) to show empty/half/full
 * state. Clicking the left half of a slot sets a half-star value; the
 * right half sets a full-star value. Hovering previews the value without
 * committing it.
 */
export function createRatingInput(container: HTMLElement, opts: RatingInputOptions): RatingInputController {
	let value = opts.initial;

	const wrap = container.createDiv({ cls: "cinevault-rating-input" });
	const starsEl = wrap.createDiv({ cls: "cinevault-rating-stars" });
	const clearBtn = wrap.createEl("button", { text: "Clear", cls: "cinevault-rating-clear" });
	clearBtn.type = "button";

	const fillWraps: HTMLElement[] = [];

	for (let i = 0; i < STAR_COUNT; i++) {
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
		return fraction <= 0.5 ? index + 0.5 : index + 1;
	}

	function paint(current: number | null): void {
		const base = current ?? 0;
		fillWraps.forEach((fillWrap, i) => {
			const amount = Math.max(0, Math.min(1, base - i));
			fillWrap.style.width = `${amount * 100}%`;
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
