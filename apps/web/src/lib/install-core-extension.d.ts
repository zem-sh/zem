export interface InstallResult {
    version: string;
    files: number;
}
/** Install the newest compatible core extension into `extensionsDir`. */
export declare function installCoreExtension(extensionsDir: string, major: number): Promise<InstallResult>;
