/**
 * Nesting Service
 * Handles nesting start/stop/display control for the nesting workflow
 * Manages the transition between main view and nest view, and controls
 * the nesting process lifecycle
 */

import type {
  MichaelNestInstance,
  SelectableNestingResult,
  RactiveInstance,
  NestViewData,
} from "../types/index.js";
import { IPC_CHANNELS } from "../types/index.js";
import { message } from "../utils/ui-helpers.js";

/**
 * File system interface for cache operations
 */
interface FileSystem {
  existsSync(path: string): boolean;
  readdirSync(path: string): string[];
  lstatSync(path: string): { isDirectory(): boolean };
  unlinkSync(path: string): void;
  rmdirSync(path: string): void;
}

/**
 * IPC renderer interface for Electron communication
 */
interface IpcRenderer {
  send(channel: string, ...args: unknown[]): void;
}

/**
 * Display callback function type
 */
export type DisplayCallback = (isNewBest?: boolean) => void;

/**
 * Progress callback function type
 */
export type ProgressCallback =
  | ((progress: { index: number; progress: number }) => void)
  | null;

/**
 * Display nest function type
 * Called to render a specific nesting result in the UI
 */
export type DisplayNestFunction = (nest: SelectableNestingResult) => void;

/**
 * Save JSON function type
 * Called to save the current nesting result to JSON file
 */
export type SaveJsonFunction = () => boolean;

/**
 * DOM element selectors used by the nesting service
 */
const SELECTORS = {
  NEST_TAB: "#nest_tab",
  NEST_DISPLAY: "#nestdisplay",
  EXPORT_WRAPPER: "#export_wrapper",
  EXPORT_BUTTON: "#export",
  STOP_BUTTON: "#stopnest",
  START_BUTTON: "#startnest",
  BACK_BUTTON: "#back",
  PROGRESS_ITEMS: "li.progress",
} as const;

/**
 * CSS classes used for button states
 */
const BUTTON_CLASSES = {
  STOP: "button stop",
  START: "button start",
  EXPORT: "button export",
  EXPORT_DISABLED: "button export disabled",
} as const;

/**
 * Cache directory path for NFP (No-Fit Polygon) calculations
 */
const NFP_CACHE_PATH = "./nfpcache";

/**
 * Nesting Service class
 * Manages the nesting workflow including start, stop, and display operations
 * Follows the pattern from main/michaelnest.js ES6 class structure
 */
export class NestingService {
  /** File system module for cache operations */
  private fs: FileSystem | null = null;

  /** IPC renderer for background process communication */
  private ipcRenderer: IpcRenderer | null = null;

  /** MichaelNest instance for nesting operations */
  private michaelNest: MichaelNestInstance | null = null;

  /** Ractive instance for nest view UI updates */
  private nestRactive: RactiveInstance<NestViewData> | null = null;

  /** Function to display a specific nesting result */
  private displayNestFn: DisplayNestFunction | null = null;

  /** Function to save current result to JSON */
  private saveJsonFn: SaveJsonFunction | null = null;

  private switchToTab?: (page: string) => boolean;

  /**
   * Create a new NestingService instance
   * Dependencies are injected for testability
   */
  constructor(options?: {
    fs?: FileSystem;
    ipcRenderer?: IpcRenderer;
    michaelNest?: MichaelNestInstance;
    nestRactive?: RactiveInstance<NestViewData>;
    displayNestFn?: DisplayNestFunction;
    saveJsonFn?: SaveJsonFunction;
    switchToTab?: (page: string) => boolean;
  }) {
    if (options) {
      this.fs = options.fs || null;
      this.ipcRenderer = options.ipcRenderer || null;
      this.michaelNest = options.michaelNest || null;
      this.nestRactive = options.nestRactive || null;
      this.displayNestFn = options.displayNestFn || null;
      this.saveJsonFn = options.saveJsonFn || null;
      this.switchToTab = options.switchToTab;
    }
  }

  /**
   * Set the file system module for cache operations
   * @param fs - Node.js fs module
   */
  setFileSystem(fs: FileSystem): void {
    this.fs = fs;
  }

  /**
   * Set the IPC renderer for background process communication
   * @param ipcRenderer - Electron IPC renderer
   */
  setIpcRenderer(ipcRenderer: IpcRenderer): void {
    this.ipcRenderer = ipcRenderer;
  }

  /**
   * Set the MichaelNest instance
   * @param michaelNest - MichaelNest instance for nesting operations
   */
  setMichaelNest(michaelNest: MichaelNestInstance): void {
    this.michaelNest = michaelNest;
  }

  /**
   * Set the Ractive instance for nest view UI updates
   * @param nestRactive - Ractive instance
   */
  setNestRactive(nestRactive: RactiveInstance<NestViewData>): void {
    this.nestRactive = nestRactive;
  }

  /**
   * Set the function to display a specific nesting result
   * @param displayNestFn - Display function
   */
  setDisplayNestFunction(displayNestFn: DisplayNestFunction): void {
    this.displayNestFn = displayNestFn;
  }

  /**
   * Set the function to save results to JSON
   * @param saveJsonFn - Save JSON function
   */
  setSaveJsonFunction(saveJsonFn: SaveJsonFunction): void {
    this.saveJsonFn = saveJsonFn;
  }

  /**
   * Delete the NFP cache directory contents
   * This clears cached no-fit polygon calculations
   */
  deleteCache(): void {
    if (!this.fs) {
      return;
    }

    const path = NFP_CACHE_PATH;

    if (this.fs.existsSync(path)) {
      try {
        const files = this.fs.readdirSync(path);
        files.forEach((file) => {
          const curPath = path + "/" + file;
          try {
            if (this.fs!.lstatSync(curPath).isDirectory()) {
              // Recursively delete subdirectories
              this.deleteFolderRecursive(curPath);
            } else {
              // Delete file
              this.fs!.unlinkSync(curPath);
            }
          } catch {
            // Ignore individual file errors, continue with others
          }
        });
      } catch {
        // Ignore errors if directory cannot be read
      }
    }
  }

  /**
   * Recursively delete a folder and its contents
   * @param path - Path to the folder to delete
   */
  private deleteFolderRecursive(path: string): void {
    if (!this.fs || !this.fs.existsSync(path)) {
      return;
    }

    try {
      const files = this.fs.readdirSync(path);
      files.forEach((file) => {
        const curPath = path + "/" + file;
        try {
          if (this.fs!.lstatSync(curPath).isDirectory()) {
            this.deleteFolderRecursive(curPath);
          } else {
            this.fs!.unlinkSync(curPath);
          }
        } catch {
          // Ignore individual file errors
        }
      });
      this.fs.rmdirSync(path);
    } catch {
      // Ignore errors if folder cannot be deleted
    }
  }

  /**
   * Check if there is at least one sheet in the parts list
   * @returns True if at least one part is marked as a sheet
   */
  hasSheet(): boolean {
    if (!this.michaelNest) {
      return false;
    }

    // quantity 0 adds no sheet; the worker would crash on an empty sheet list.
    return this.michaelNest.parts.some((part) => part.sheet && part.quantity > 0);
  }

  /**
   * Check if there are any parts to nest
   * @returns True if there are parts in the list
   */
  hasParts(): boolean {
    if (!this.michaelNest) {
      return false;
    }

    return this.michaelNest.parts.length > 0;
  }

  /**
   * Check if nesting is currently running
   * @returns True if nesting is in progress
   */
  isWorking(): boolean {
    return this.michaelNest?.working || false;
  }

  /**
   * Enable the export button
   */
  private enableExportButton(): void {
    const exportWrapper = document.querySelector(SELECTORS.EXPORT_WRAPPER);
    const exportButton = document.querySelector(SELECTORS.EXPORT_BUTTON);

    if (exportWrapper) {
      exportWrapper.className = "active";
    }
    if (exportButton) {
      exportButton.className = BUTTON_CLASSES.EXPORT;
    }
  }

  /**
   * Disable the export button
   */
  private disableExportButton(): void {
    const exportWrapper = document.querySelector(SELECTORS.EXPORT_WRAPPER);
    const exportButton = document.querySelector(SELECTORS.EXPORT_BUTTON);

    if (exportWrapper) {
      exportWrapper.className = "";
    }
    if (exportButton) {
      exportButton.className = BUTTON_CLASSES.EXPORT_DISABLED;
    }
  }

  /**
   * Clear progress indicators in the UI
   */
  private clearProgressIndicators(): void {
    const progressItems = document.querySelectorAll(SELECTORS.PROGRESS_ITEMS);
    progressItems.forEach((p) => {
      p.removeAttribute("id");
      p.className = "progress";
    });
  }

  private updateRunState(running: boolean): void {
    const button = document.querySelector(SELECTORS.STOP_BUTTON);
    if (button) {
      button.className = running ? BUTTON_CLASSES.STOP : BUTTON_CLASSES.START;
      button.textContent = running ? "Stop nest" : "Start nest";
    }
    document.querySelector(SELECTORS.NEST_TAB)?.toggleAttribute("data-running", running);
  }

  private setStatus(text: string): void {
    const status = document.querySelector("#nest-status");
    if (status) status.textContent = text;
  }

  private clearResultsView(): void {
    const display = document.querySelector(SELECTORS.NEST_DISPLAY);
    if (display) display.innerHTML = "";
    this.nestRactive?.update("nests");
    this.disableExportButton();
  }

  /**
   * Create the display callback for nesting results
   * This callback is called when a new nesting result is available
   * @returns Display callback function bound to this service
   */
  private createDisplayCallback(): DisplayCallback {
    return (isNewBest = true) => {
      if (!this.michaelNest || !this.nestRactive) {
        return;
      }

      if (this.michaelNest.nests.length === 0) {
        this.clearResultsView();
        return;
      }

      // Get currently selected nests
      const selected = this.michaelNest.nests.filter((n) => n.selected);

      // Only change focus if latest nest is selected or none selected
      // This preserves user selection when they're viewing a specific result
      // A worse result inserted further down must not move the focus.
      if (
        selected.length === 0 ||
        (isNewBest &&
          this.michaelNest.nests.length > 1 &&
          this.michaelNest.nests[1].selected)
      ) {
        // Deselect all nests
        this.michaelNest.nests.forEach((n) => {
          n.selected = false;
        });

        // Select and display the latest (first) nest
        if (this.michaelNest.nests.length > 0) {
          const latestNest = this.michaelNest.nests[0];
          latestNest.selected = true;

          if (this.displayNestFn) {
            this.displayNestFn(latestNest);
          }
        }
      }

      // Update the Ractive nests list
      this.nestRactive.update("nests");

      // Enable the export button
      this.enableExportButton();
    };
  }

  /**
   * Start the nesting process
   * @param progressCallback - Optional callback for progress updates
   * @returns True if nesting was started successfully
   */
  startNesting(progressCallback?: ProgressCallback): boolean {
    if (!this.michaelNest) {
      message("MichaelNest instance not available", true);
      return false;
    }

    if (this.isWorking()) {
      this.switchToTab?.("nest");
      return false;
    }

    if (!this.hasParts()) {
      message("Please import some parts first");
      return false;
    }
    if (!this.hasSheet()) {
      message("Please mark at least one part as the sheet");
      return false;
    }

    this.michaelNest.reset();
    this.clearResultsView();
    this.deleteCache();
    this.michaelNest.start(progressCallback || null, this.createDisplayCallback());
    this.updateRunState(true);
    this.setStatus("Nesting…");
    this.switchToTab?.("nest");
    return true;
  }

  stopNesting(): boolean {
    if (!this.michaelNest?.working) return false;

    this.michaelNest.stop();
    this.ipcRenderer?.send(IPC_CHANNELS.BACKGROUND_STOP);
    this.clearProgressIndicators();
    document.querySelector("#progressbar")?.removeAttribute("style");
    this.updateRunState(false);

    const best = this.michaelNest.nests[0];
    if (best) {
      this.selectNest(best);
      this.setStatus(this.saveJsonFn?.() ? "Best nest saved" : "Best nest not saved");
    } else {
      this.setStatus("No completed nest to save");
    }
    return true;
  }

  handleStopStartToggle(): void {
    if (this.isWorking()) this.stopNesting();
    else this.startNesting();
  }

  goBack(): void {
    this.switchToTab?.("home");
  }

  /**
   * Get the current nesting results
   * @returns Array of nesting results
   */
  getNests(): SelectableNestingResult[] {
    return this.michaelNest?.nests || [];
  }

  /**
   * Get the currently selected nesting result
   * @returns Selected nesting result or null
   */
  getSelectedNest(): SelectableNestingResult | null {
    if (!this.michaelNest) {
      return null;
    }

    const selected = this.michaelNest.nests.filter((n) => n.selected);
    return selected.length > 0 ? selected[selected.length - 1] : null;
  }

  /**
   * Select a specific nesting result and display it
   * @param nest - The nesting result to select
   */
  selectNest(nest: SelectableNestingResult): void {
    if (!this.michaelNest) {
      return;
    }

    // Deselect all nests
    this.michaelNest.nests.forEach((n) => {
      n.selected = false;
    });

    // Select the specified nest
    nest.selected = true;

    // Display it
    if (this.displayNestFn) {
      this.displayNestFn(nest);
    }

    // Update the UI
    if (this.nestRactive) {
      this.nestRactive.update("nests");
    }
  }

  /**
   * Bind event handlers to DOM elements
   * Call this after the DOM is ready
   */
  bindEventHandlers(): void {
    // Bind start button
    const startButton = document.querySelector(SELECTORS.START_BUTTON);
    if (startButton) {
      startButton.addEventListener("click", () => this.startNesting());
    }

    // Bind stop/start toggle button
    const stopButton = document.querySelector(SELECTORS.STOP_BUTTON);
    if (stopButton) {
      stopButton.addEventListener("click", () => this.handleStopStartToggle());
    }

    // Bind back button
    const backButton = document.querySelector(SELECTORS.BACK_BUTTON);
    if (backButton) {
      backButton.addEventListener("click", () => this.goBack());
    }
  }

  /**
   * Create and return a new NestingService instance
   * @param options - Optional configuration options
   * @returns New NestingService instance
   */
  static create(
    options?: ConstructorParameters<typeof NestingService>[0],
  ): NestingService {
    return new NestingService(options);
  }
}

/**
 * Factory function to create a nesting service
 * @param options - Optional configuration options
 * @returns New NestingService instance
 */
export function createNestingService(
  options?: ConstructorParameters<typeof NestingService>[0],
): NestingService {
  return NestingService.create(options);
}
