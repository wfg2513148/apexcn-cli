import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { describe, expect, test } from "vitest";

const repoRoot = join(__dirname, "..");
const packageVersion = (JSON.parse(readRepoFile("package.json")) as { version: string }).version;
const posixTest = process.platform === "win32" ? test.skip : test;

function readRepoFile(path: string): string {
  return readFileSync(join(repoRoot, path), "utf8");
}

function prepareUnsafeArchive(root: string, name: string, type: string) {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, "utf8");
  for (const offset of [100, 108, 116]) header.write("0000644\0", offset, 8, "ascii");
  header.write("00000000000\0", 124, 12, "ascii");
  header.write("00000000000\0", 136, 12, "ascii");
  header.fill(32, 148, 156);
  header.write(type, 156, 1, "ascii");
  if (type === "1" || type === "2") header.write("../outside", 157, 100, "ascii");
  header.write("ustar\0", 257, 6, "ascii");
  header.write("00", 263, 2, "ascii");
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
  const archive = join(root, "unsafe.tgz");
  writeFileSync(archive, gzipSync(Buffer.concat([header, Buffer.alloc(1024)])));
  const checksums = join(root, "checksums.txt");
  writeFileSync(checksums, `${createHash("sha256").update(readFileSync(archive)).digest("hex")}  apexcn-cli.tgz\n`);
  return { archive, checksums };
}

function execNpm(args: string[]): string {
  if (process.env.npm_execpath) {
    return execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
      cwd: repoRoot,
      encoding: "utf8"
    });
  }
  return execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", args, {
    cwd: repoRoot,
    encoding: "utf8"
  });
}

function preparePackage(root: string): { archive: string; checksums: string } {
  const version = (JSON.parse(readRepoFile("package.json")) as { version: string }).version;
  execNpm(["pack", "--pack-destination", root]);
  const archive = join(root, "apexcn-cli.tgz");
  cpSync(join(root, `apexcn-cli-${version}.tgz`), archive);
  const digest = createHash("sha256").update(readFileSync(archive)).digest("hex");
  const checksums = join(root, "checksums.txt");
  writeFileSync(checksums, `${digest}  apexcn-cli.tgz\n`);
  return { archive, checksums };
}

function installEnvironment(
  root: string,
  packagePaths: { archive: string; checksums: string },
  extra: NodeJS.ProcessEnv = {}
): NodeJS.ProcessEnv {
  const home = join(root, "home");
  const bin = join(root, "bin");
  mkdirSync(home, { recursive: true });
  mkdirSync(bin, { recursive: true });
  return {
    ...process.env,
    HOME: home,
    APEXCN_CLI_PACKAGE_URL: pathToFileURL(packagePaths.archive).href,
    APEXCN_CLI_CHECKSUMS_URL: pathToFileURL(packagePaths.checksums).href,
    APEXCN_CLI_INSTALL_ROOT: join(root, "install"),
    APEXCN_CLI_BIN_DIR: bin,
    PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`,
    ...extra
  };
}

function defaultInstallEnvironment(
  root: string,
  packagePaths: { archive: string; checksums: string },
  extra: NodeJS.ProcessEnv = {}
): NodeJS.ProcessEnv {
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  return {
    ...process.env,
    HOME: home,
    APEXCN_CLI_PACKAGE_URL: pathToFileURL(packagePaths.archive).href,
    APEXCN_CLI_CHECKSUMS_URL: pathToFileURL(packagePaths.checksums).href,
    ...extra
  };
}

describe("zero-argument one-click installers", () => {
  posixTest.each(["missing", "false success"])("rejects a %s package download before reading checksums", (mode) => {
    const root = mkdtempSync(join(tmpdir(), "apexcn-download-"));
    try {
      const env = installEnvironment(root, { archive: join(root, "missing.tgz"), checksums: join(root, "checksums.txt") });
      if (mode === "false success") {
        writeFileSync(join(root, "bin", "curl"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
      }
      const result = spawnSync("bash", ["scripts/install-agent.sh"], { cwd: repoRoot, env, encoding: "utf8" });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Unable to download apexcn-cli.tgz.");
      expect(existsSync(join(root, "install"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  posixTest.each([
    ["/absolute.marker", "0", "path"],
    ["../parent.marker", "0", "path"],
    ["package/../../parent.marker", "0", "path"],
    ["C:/drive.marker", "0", "path"],
    ["package\\..\\windows.marker", "0", "path"],
    ["package/symlink", "2", "entry type"],
    ["package/hardlink", "1", "entry type"]
  ])("rejects unsafe archive member %s before extraction", (name, type, reason) => {
    const root = mkdtempSync(join(tmpdir(), "apexcn-unsafe-"));
    try {
      const packagePaths = prepareUnsafeArchive(root, name, type);
      const env = installEnvironment(root, packagePaths);
      const sentinel = join(root, "install", "sentinel");
      mkdirSync(join(root, "install"));
      writeFileSync(sentinel, "original installation");
      const result = spawnSync("bash", ["scripts/install-agent.sh"], { cwd: repoRoot, env, encoding: "utf8" });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain(`Unsafe package archive ${reason}`);
      expect(readFileSync(sentinel, "utf8")).toBe("original installation");
      expect(existsSync(join(root, "bin", "apexcn"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test.each(["scripts/install-agent.sh", "scripts/install-agent.ps1"])("%s checks member paths and types before extraction", (path) => {
    const script = readRepoFile(path);
    expect(script).toContain("Unsafe package archive path.");
    expect(script).toContain("Unsafe package archive entry type.");
    expect(script.indexOf("tar -tzPf")).toBeLessThan(script.indexOf("tar -xzf"));
    expect(script.indexOf("tar -tvzPf")).toBeLessThan(script.indexOf("tar -xzf"));
  });

  test("shell installer keeps a minimal public surface and mandatory checksum verification", () => {
    const script = readRepoFile("scripts/install-agent.sh");

    expect(script.split("\n").length).toBeLessThanOrEqual(180);
    expect(script).toContain('[[ "$#" -eq 0 ]]');
    expect(script).toContain("takes no arguments");
    expect(script).toContain("checksums.txt");
    expect(script).toContain("Checksum verification failed");
    expect(script).toContain("Verified package checksum");
    expect(script).toContain("releases/latest/download/apexcn-cli.tgz");
    expect(script).toContain('ln -sfn "$cli_entrypoint" "$launcher"');
    expect(script).toContain("APEXCN_CLI_SKILL_HOME");
    expect(script).not.toContain("APEXCN_API_KEY");
    for (const option of [
      "--dry-run",
      "--source-dir",
      "--package-url",
      "--repo",
      "--ref",
      "--install-root",
      "--bin-dir",
      "--install-agent-skills"
    ]) {
      expect(script).not.toContain(option);
    }
  });

  test("PowerShell installer keeps the same zero-argument security contract", () => {
    const script = readRepoFile("scripts/install-agent.ps1");

    expect(script.split("\n").length).toBeLessThanOrEqual(180);
    expect(script).toContain("$args.Count");
    expect(script).toContain("takes no arguments");
    expect(script).toContain("checksums.txt");
    expect(script).toContain("Checksum verification failed");
    expect(script).toContain("Verified package checksum");
    expect(script).toContain("releases/latest/download/apexcn-cli.tgz");
    expect(script).toContain("$UsingDefaultPaths");
    expect(script).toContain("if ($UsingDefaultPaths -and $Resolved");
    expect(script).toContain("APEXCN_CLI_SKILL_HOME");
    expect(script).toContain("$StagingRoot");
    expect(script).toContain("$PreviousRoot");
    expect(script).toContain("Staged launcher verification failed");
    expect(script).toContain("Installed launcher verification failed");
    expect(script).toContain('$env:OS -eq "Windows_NT"');
    expect(script).not.toContain("APEXCN_API_KEY");
    expect(script).not.toContain("param(");
    expect(script).not.toContain("[switch]");
  });

  posixTest("piped shell installer installs a directly executable launcher without consuming auth", () => {
    const root = mkdtempSync(join(tmpdir(), "apexcn-zero-install-"));
    const packagePaths = preparePackage(root);
    const env = installEnvironment(root, packagePaths, {
      APEXCN_API_KEY: "must-not-be-consumed"
    });

    try {
      const result = spawnSync("bash", [], {
        cwd: repoRoot,
        env,
        encoding: "utf8",
        input: readRepoFile("scripts/install-agent.sh")
      });

      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("Verified package checksum");
      expect(result.stdout).toContain("Authentication is configured after installation");
      expect(result.stdout).toContain(`bash \"${join(root, "install", "package", "scripts", "lifecycle-agent.sh")}\" upgrade`);
      expect(result.stdout).toContain("rollback --backup \"<backup-path>\" --yes");
      expect(result.stdout).toContain("uninstall --yes");
      expect(result.stdout).not.toContain("Configuring apexcn auth");
      expect(execFileSync(join(root, "bin", "apexcn"), ["--version"], {
        env,
        encoding: "utf8"
      })).toBe(`${packageVersion}\n`);
      expect(existsSync(join(root, "home", ".apexcn", "config.json"))).toBe(false);
      expect(existsSync(join(root, "home", ".agents", "skills", "apexcn-cli", "SKILL.md"))).toBe(true);
      expect(existsSync(join(root, "home", ".codex", "skills", "apexcn-cli", "SKILL.md"))).toBe(true);
      expect(existsSync(join(root, "home", ".agents", "skills", "apexcn-cli", "intent-routes.json"))).toBe(true);
      expect(existsSync(join(root, "home", ".codex", "skills", "apexcn-cli", "intent-routes.json"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  posixTest("shell installer supports relative destinations from another working directory", () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "apexcn-relative-install-")));
    try {
      const packagePaths = preparePackage(root);
      const env = installEnvironment(root, packagePaths, {
        APEXCN_CLI_INSTALL_ROOT: "relative install",
        APEXCN_CLI_BIN_DIR: "relative bin"
      });
      const result = spawnSync("bash", [join(repoRoot, "scripts/install-agent.sh")], { cwd: root, env, encoding: "utf8" });
      expect(result.status, result.stderr).toBe(0);
      const cli = join(root, "relative install", "package");
      expect(readFileSync(join(cli, ".apexcn-install-root"), "utf8").trim()).toBe(join(root, "relative install"));
      expect(readFileSync(join(cli, ".apexcn-bin-dir"), "utf8").trim()).toBe(join(root, "relative bin"));
      expect(execFileSync(join(root, "relative bin", "apexcn"), ["--version"], { cwd: repoRoot, env, encoding: "utf8" }))
        .toBe(`${packageVersion}\n`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  posixTest("shell installer can isolate every skill write from the real user home", () => {
    const root = mkdtempSync(join(tmpdir(), "apexcn-skill-isolation-"));
    const packagePaths = preparePackage(root);
    const realHome = join(root, "real-home");
    const isolatedSkillHome = join(root, "isolated-skill-home");
    const sentinel = join(realHome, ".codex", "skills", "apexcn-cli", "sentinel.txt");
    mkdirSync(join(sentinel, ".."), { recursive: true });
    writeFileSync(sentinel, "preserve\n");

    try {
      const result = spawnSync("bash", [], {
        cwd: repoRoot,
        env: installEnvironment(root, packagePaths, {
          HOME: realHome,
          APEXCN_CLI_SKILL_HOME: isolatedSkillHome
        }),
        encoding: "utf8",
        input: readRepoFile("scripts/install-agent.sh")
      });

      expect(result.status, result.stderr).toBe(0);
      expect(readFileSync(sentinel, "utf8")).toBe("preserve\n");
      expect(existsSync(join(isolatedSkillHome, ".agents", "skills", "apexcn-cli", "SKILL.md"))).toBe(true);
      expect(existsSync(join(isolatedSkillHome, ".codex", "skills", "apexcn-cli", "SKILL.md"))).toBe(true);
      expect(existsSync(join(isolatedSkillHome, ".config", "opencode", "skills", "apexcn-cli", "SKILL.md"))).toBe(true);
      expect(existsSync(join(isolatedSkillHome, ".agents", "skills", "apexcn-cli", "intent-routes.json"))).toBe(true);
      expect(existsSync(join(isolatedSkillHome, ".codex", "skills", "apexcn-cli", "intent-routes.json"))).toBe(true);
      expect(existsSync(join(isolatedSkillHome, ".config", "opencode", "skills", "apexcn-cli", "intent-routes.json"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  posixTest("shell installer rejects every command-line argument", () => {
    const result = spawnSync("bash", ["scripts/install-agent.sh", "--yes"], {
      cwd: repoRoot,
      encoding: "utf8"
    });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain("takes no arguments");
  });

  posixTest("shell installer fails closed on a checksum mismatch", () => {
    const root = mkdtempSync(join(tmpdir(), "apexcn-zero-checksum-"));
    const packagePaths = preparePackage(root);
    writeFileSync(packagePaths.checksums, `${"0".repeat(64)}  apexcn-cli.tgz\n`);

    try {
      const result = spawnSync("bash", ["scripts/install-agent.sh"], {
        cwd: repoRoot,
        env: installEnvironment(root, packagePaths),
        encoding: "utf8"
      });

      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("Checksum verification failed");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  posixTest("shell installer preserves an existing installation when a checksummed archive is truncated", () => {
    const root = mkdtempSync(join(tmpdir(), "apexcn-zero-truncated-"));
    const packagePaths = preparePackage(root);
    const truncatedArchive = join(root, "truncated.tgz");
    const truncatedChecksums = join(root, "truncated-checksums.txt");
    const archiveBytes = readFileSync(packagePaths.archive);
    writeFileSync(truncatedArchive, archiveBytes.subarray(0, Math.floor(archiveBytes.length / 2)));
    const digest = createHash("sha256").update(readFileSync(truncatedArchive)).digest("hex");
    writeFileSync(truncatedChecksums, `${digest}  apexcn-cli.tgz\n`);
    const installRoot = join(root, "install");
    const sentinel = join(installRoot, "sentinel.txt");
    mkdirSync(installRoot, { recursive: true });
    writeFileSync(sentinel, "preserve\n");

    try {
      const result = spawnSync("bash", ["scripts/install-agent.sh"], {
        cwd: repoRoot,
        env: installEnvironment(root, {
          archive: truncatedArchive,
          checksums: truncatedChecksums
        }),
        encoding: "utf8"
      });

      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain("Verified package checksum");
      expect(readFileSync(sentinel, "utf8")).toBe("preserve\n");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  posixTest("shell installer replaces a working older apexcn-cli launcher", () => {
    const root = mkdtempSync(join(tmpdir(), "apexcn-zero-shadow-"));
    const packagePaths = preparePackage(root);
    const shadowBin = join(root, "shadow-bin");
    const shadow = join(shadowBin, "apexcn");
    mkdirSync(shadowBin);
    writeFileSync(shadow, `#!/usr/bin/env bash
# apexcn-cli launcher for dist/index.js
[[ "\${1:-}" == "--help" ]] && { printf 'topic|thread\\n'; exit 0; }
[[ "\${1:-}" == "--version" ]] && { printf '0.18.8\\n'; exit 0; }
exit 0
`);
    chmodSync(shadow, 0o755);
    const env = defaultInstallEnvironment(root, packagePaths, {
      PATH: `${shadowBin}${delimiter}${process.env.PATH ?? ""}`
    });

    try {
      const result = spawnSync("bash", ["scripts/install-agent.sh"], {
        cwd: repoRoot,
        env,
        encoding: "utf8"
      });

      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("Updated shell-resolved launcher");
      expect(execFileSync(shadow, ["--version"], { env, encoding: "utf8" })).toBe(`${packageVersion}\n`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  posixTest("shell installer with custom paths never rewrites an external PATH launcher", () => {
    const root = mkdtempSync(join(tmpdir(), "apexcn-zero-contained-"));
    const packagePaths = preparePackage(root);
    const externalBin = join(root, "external-bin");
    const externalLauncher = join(externalBin, "apexcn");
    const originalLauncher = `#!/usr/bin/env bash
# external apexcn-cli launcher for dist/index.js
printf 'external launcher\\n'
`;
    mkdirSync(externalBin);
    writeFileSync(externalLauncher, originalLauncher);
    chmodSync(externalLauncher, 0o755);
    const env = installEnvironment(root, packagePaths, {
      PATH: `${externalBin}${delimiter}${process.env.PATH ?? ""}`
    });

    try {
      const result = spawnSync("bash", ["scripts/install-agent.sh"], {
        cwd: repoRoot,
        env,
        encoding: "utf8"
      });

      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).not.toContain("Updated shell-resolved launcher");
      expect(readFileSync(externalLauncher, "utf8")).toBe(originalLauncher);
      expect(execFileSync(join(root, "bin", "apexcn"), ["--version"], { env, encoding: "utf8" }))
        .toBe(`${packageVersion}\n`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  test.each(["absolute", "relative"])("PowerShell installer supports %s destinations when pwsh is available", (pathMode) => {
    const powershell = process.env.APEXCN_TEST_POWERSHELL ?? process.env.PWSH_BIN ?? "pwsh";
    if (spawnSync(powershell, ["-NoProfile", "-Command", "$PSVersionTable.PSVersion.ToString()"]).status !== 0) {
      return;
    }
    const root = realpathSync(mkdtempSync(join(tmpdir(), "apexcn-zero-pwsh-")));
    const packagePaths = preparePackage(root);
    const env = {
      ...installEnvironment(root, packagePaths),
      USERPROFILE: join(root, "home"),
      LOCALAPPDATA: join(root, "local"),
      APEXCN_CLI_SKILL_HOME: join(root, "home"),
      APEXCN_CLI_INSTALL_ROOT: pathMode === "relative" ? "install" : join(root, "install"),
      APEXCN_CLI_BIN_DIR: pathMode === "relative" ? "bin" : join(root, "bin")
    };

    try {
      const result = spawnSync(powershell, [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        join(repoRoot, "scripts/install-agent.ps1")
      ], { cwd: root, env, encoding: "utf8" });

      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("Verified package checksum");
      const cli = join(root, "install", "package");
      expect(realpathSync.native(readFileSync(join(cli, ".apexcn-install-root"), "utf8").trim())).toBe(realpathSync.native(join(root, "install")));
      expect(realpathSync.native(readFileSync(join(cli, ".apexcn-bin-dir"), "utf8").trim())).toBe(realpathSync.native(join(root, "bin")));
      expect(execFileSync(process.execPath, [
        join(root, "install", "package", "dist", "index.js"),
        "--version"
      ], { env, encoding: "utf8" })).toBe(`${(JSON.parse(readRepoFile("package.json")) as { version: string }).version}\n`);
      expect(existsSync(join(root, "home", ".apexcn", "config.json"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  test("primary docs expose the zero-argument commands and separate authentication", () => {
    for (const [path, keyBoundary] of [
      ["README.md", "Installation does not accept an API key"],
      ["README.zh-CN.md", "安装命令不接收 API key"]
    ]) {
      const doc = readRepoFile(path);
      expect(doc).toContain('bash -euo pipefail -c');
      expect(doc).toContain('curl -fsSL -o "$tmp" https://github.com/wfg2513148/apexcn-cli/releases/latest/download/install-agent.sh');
      expect(doc).toContain('bash "$tmp"');
      expect(doc).toContain('irm "https://github.com/wfg2513148/apexcn-cli/releases/latest/download/install-agent.ps1" | iex');
      expect(doc).toContain(keyBoundary);
      expect(doc).not.toContain("APEXCN_CLI_INSTALL_AGENT_SKILLS");
      expect(doc).not.toContain("APEXCN_CLI_YES");
      expect(doc).not.toContain("bash -s --");
      expect(doc).not.toContain("install-agent.sh | bash");
    }
  });

  test("bundled skill keeps installation and authentication separate", () => {
    const skill = readRepoFile("agent-skill/SKILL.md");

    expect(skill).toContain("Never pass an API key");
    expect(skill).toContain("--token-env APEXCN_API_KEY");
    expect(skill).toContain("apexcn auth audit --json");
    expect(skill).toContain("Do not output the full API key");
    expect(skill).toContain("prefer `replyUrl` for a published reply");
    expect(skill).toContain("label `originalUrl` separately as the original source");
    expect(skill).toContain("label is the evidence's full `title`");
    expect(skill).toContain("never show a bare `S1`, `S4`");
    expect(skill).toContain("Do not open, validate, or score URLs embedded in user-authored prompts, drafts, topic bodies, or reply bodies");
  });
});
