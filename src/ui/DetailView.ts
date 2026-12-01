import { ItemView, ViewStateResult, WorkspaceLeaf } from "obsidian";
import type { LibraryRepository } from "../data/library-repository";
import { DetailContent } from "./DetailContent";
import type { EntryRefreshResult } from "../data/metadata-refresh-service";

export const VIEW_TYPE_DETAIL = "cinevault-detail-view";

/**
 * One tab per title (see ARCHITECTURE.md decision #3), identified by
 * MediaEntry id, passed through setState/getState the same way
 * LibraryView's active tab is.
 *
 * All actual rendering/actions live in DetailContent — this class is just
 * the workspace-leaf shell around it. See DetailModal for the other shell.
 */
export class DetailView extends ItemView {
	private content: DetailContent | null = null;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly repository: LibraryRepository,
		private readonly getMaxRating: () => number,
		private readonly refreshEntry: (id: string) => Promise<EntryRefreshResult>
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_DETAIL;
	}

	getDisplayText(): string {
		return this.content?.getCurrentEntry()?.title ?? "CineVault";
	}

	getIcon(): string {
		return "clapperboard";
	}

	getState(): Record<string, unknown> {
		return { entryId: this.content?.getEntryId() ?? null };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		await super.setState(state, result);
		const id = (state as { entryId?: unknown } | null)?.entryId;
		if (typeof id === "string") {
			this.content?.setEntryId(id);
		}
	}

	async onOpen(): Promise<void> {
		const container = this.contentEl;
		container.empty();
		this.content = new DetailContent(this.app, this.repository, container, () => this.leaf.detach(), this.getMaxRating, this.refreshEntry);
	}

	async onClose(): Promise<void> {
		this.content?.destroy();
		this.content = null;
	}
}
