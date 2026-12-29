const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

module.exports = async function afterPack(context) {
  // Apple chips refuse a program without any signature. This one names nobody, so macOS still asks on the first start.
  if (context.electronPlatformName === "darwin") {
    execFileSync("codesign", ["--force", "--deep", "--sign", "-", path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)], { stdio: "inherit" });
    return;
  }
  if (context.electronPlatformName !== "win32") return;

  const projectDir = context.packager.projectDir;
  const iconPath = path.join(projectDir, "build", "icon.ico");
  const exeName = `${context.packager.appInfo.productFilename}.exe`;
  const exePath = path.join(context.appOutDir, exeName);

  if (!fs.existsSync(iconPath)) {
    throw new Error(`[adret] Missing Windows icon at ${iconPath}`);
  }
  if (!fs.existsSync(exePath)) {
    throw new Error(`[adret] Missing packaged executable at ${exePath}`);
  }

  const rceditPath = path.join(projectDir, "node_modules", "rcedit", "bin", "rcedit-x64.exe");
  console.log(`[adret] Stamping Windows executable icon with ${path.relative(projectDir, iconPath)}`);
  execFileSync(
    rceditPath,
    [
      exePath,
      "--set-file-version", context.packager.appInfo.version,
      "--set-product-version", context.packager.appInfo.version,
      "--set-icon",
      iconPath,
      "--set-version-string",
      "ProductName",
      context.packager.appInfo.productName,
      "--set-version-string",
      "FileDescription",
      context.packager.appInfo.productName,
    ],
    { stdio: "inherit" },
  );
};
