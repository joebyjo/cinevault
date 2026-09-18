import { Notice, Plugin } from "obsidian";

export default class CineVaultPlugin extends Plugin {
	async onload(): Promise<void> {
		console.log("CineVault: loading");

		// Temporary test command — will be replaced by real commands
		// ("Open Library", "Add Movie or TV Show", etc.) in later phases.
		this.addCommand({
			id: "cinevault-hello",
			name: "CineVault: Say hello (test command)",
			callback: () => {
				new Notice("CineVault is alive.");
			},
		});
	}

	onunload(): void {
		console.log("CineVault: unloading");
	}
}
