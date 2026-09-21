import { Setting } from "obsidian";
import { createRatingInput } from "./rating-input";

export interface WatchDetailsValues {
	rating: number | null;
	review: string;
	watchedDate: string;
}

export interface WatchDetailsFieldsController {
	getValues(): WatchDetailsValues;
}

/**
 * Renders the rating/date/review trio shared by the Add flow's "mark as
 * watched" step and the Detail view's "Edit" and "Mark as watched" modals.
 * Pure DOM-building + local state — the caller decides what to do with the
 * values (create a new note vs. update an existing one).
 */
export function renderWatchDetailsFields(
	container: HTMLElement,
	initial: WatchDetailsValues,
	maxRating: number
): WatchDetailsFieldsController {
	let review = initial.review;
	let watchedDate = initial.watchedDate;

	const ratingRow = container.createDiv({ cls: "cinevault-rating-row" });
	ratingRow.createSpan({ text: "Rating", cls: "cinevault-field-label" });
	const ratingController = createRatingInput(ratingRow, {
		initial: initial.rating,
		max: maxRating,
		onChange: () => {
			/* value read on demand via getValues() */
		},
	});

	new Setting(container).setName("Watched on").addText((text) => {
		text.inputEl.type = "date";
		text.setValue(watchedDate);
		text.onChange((value) => {
			watchedDate = value;
		});
	});

	new Setting(container)
		.setName("Review")
		.setDesc("Optional. Plain Markdown — you can keep writing in the note afterward.")
		.addTextArea((ta) => {
			ta.setPlaceholder("What did you think?");
			ta.setValue(review);
			ta.onChange((value) => {
				review = value;
			});
			ta.inputEl.rows = 5;
			ta.inputEl.addClass("cinevault-review-textarea");
		});

	return {
		getValues: () => ({
			rating: ratingController.getValue(),
			review,
			watchedDate,
		}),
	};
}