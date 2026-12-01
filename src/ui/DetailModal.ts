import { App, Modal } from "obsidian";
import type { LibraryRepository } from "../data/library-repository";
import { DetailContent } from "./DetailContent";
import type { EntryRefreshResult } from "../data/metadata-refresh-service";

/**
 * Modal shell around DetailContent — the alternative to DetailView's
 * workspace tab, selected via the "Detail view mode" setting. Contains no
 * rendering/action logic of its own; see DetailContent for that.
 */
export class DetailModal extends Modal {
	private content: DetailContent | null = null;

	constructor(
		app: App,
		private readonly repository: LibraryRepository,
		private readonly entryId: string,
		private readonly getMaxRating: () => number,
		private readonly refreshEntry: (id: string) => Promise<EntryRefreshResult>
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass("cinevault-detail-modal");
		const container = this.contentEl;
		container.addClass("cinevault-detail-modal-body");
		// Closing the modal is the entire "return to the Library" behavior
		// here — no leaf is ever created or touched, unlike DetailView.
		this.content = new DetailContent(this.app, this.repository, container, () => this.close(), this.getMaxRating, this.refreshEntry, () => this.close());
		this.content.setEntryId(this.entryId);
	}

	onClose(): void {
		this.content?.destroy();
		this.content = null;
		this.contentEl.empty();
	}
}