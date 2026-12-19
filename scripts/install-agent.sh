#!/usr/bin/env bash
set -euo pipefail

[[ "$#" -eq 0 ]] || {
  printf '[apexcn-cli] install-agent.sh takes no arguments.\n' >&2
  exit 2
}

package_url="${APEXCN_CLI_PACKAGE_URL:-https://github.com/wfg2513148/apexcn-cli/releases/latest/download/apexcn-cli.tgz}"
checksums_url="${APEXCN_CLI_CHECKSUMS_URL:-${package_url%/*}/checksums.txt}"
default_install_root="$HOME/.apexcn/tools/apexcn-cli"
default_bin_dir="$HOME/.local/bin"
install_root="${APEXCN_CLI_INSTALL_ROOT:-$default_install_root}"
bin_dir="${APEXCN_CLI_BIN_DIR:-$default_bin_dir}"
[[ "$install_root" == /* ]] || install_root="$PWD/$install_root"
[[ "$bin_dir" == /* ]] || bin_dir="$PWD/$bin_dir"
skill_home="${APEXCN_CLI_SKILL_HOME:-$HOME}"
tmp_dir="$(mktemp -d)"
stage_root=""
trap 'rm -rf "$tmp_dir" "${stage_root:-}"' EXIT

log() {
  printf '[apexcn-cli] %s\n' "$1"
}

die() {
  printf '[apexcn-cli] %s\n' "$1" >&2
  exit 1
}

download() {
  # macOS curl can report success after a failed file:// transfer with --retry.
  curl -fsSL --retry 5 --retry-delay 2 --connect-timeout 20 --max-time 300 "$1" -o "$2" &&
    [[ -s "$2" ]]
}

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 "$1" | awk '{print $NF}'
  else
    die "A SHA-256 tool is required."
  fi
}

command -v node >/dev/null 2>&1 || die "Node.js 20 or newer is required."
command -v curl >/dev/null 2>&1 || die "curl is required."
command -v tar >/dev/null 2>&1 || die "tar is required."
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' \
  || die "Node.js 20 or newer is required."

archive="$tmp_dir/apexcn-cli.tgz"
checksums="$tmp_dir/checksums.txt"
log "Downloading apexcn-cli package: $package_url"
download "$package_url" "$archive" || die "Unable to download apexcn-cli.tgz."
download "$checksums_url" "$checksums" || die "Unable to download checksums.txt."
expected="$(awk '$2 == "apexcn-cli.tgz" || $2 == "*apexcn-cli.tgz" { print $1; exit }' "$checksums" | tr '[:upper:]' '[:lower:]')"
[[ "$expected" =~ ^[0-9a-fA-F]{64}$ ]] || die "checksums.txt has no valid apexcn-cli.tgz checksum."
actual="$(sha256 "$archive" | tr '[:upper:]' '[:lower:]')"
[[ "$actual" == "$expected" ]] || die "Checksum verification failed for apexcn-cli.tgz."
log "Verified package checksum."

# Inspect original member names before tar can normalize them during extraction.
LC_ALL=C tar -tzPf "$archive" > "$tmp_dir/members" || die "Unable to inspect package archive."
awk '/^\// || /\\/ || /:/ || /(^|\/)\.\.(\/|$)/ || /[[:cntrl:]]/ { exit 1 }
  END { if (NR == 0) exit 1 }' "$tmp_dir/members" || die "Unsafe package archive path."
LC_ALL=C tar -tvzPf "$archive" > "$tmp_dir/types" || die "Unable to inspect package archive."
awk 'substr($0, 1, 1) != "-" && substr($0, 1, 1) != "d" { exit 1 }' \
  "$tmp_dir/types" || die "Unsafe package archive entry type."

install_parent="$(dirname "$install_root")"
mkdir -p "$install_parent"
stage_root="$(mktemp -d "$install_parent/.apexcn-cli-stage.XXXXXX")"
tar -xzf "$archive" -C "$stage_root"
cli_root="$stage_root"
[[ -f "$cli_root/package.json" ]] || cli_root="$stage_root/package"
[[ -f "$cli_root/package.json" ]] || die "Downloaded package is missing package.json."
[[ -f "$cli_root/dist/index.js" ]] || die "Downloaded package is missing dist/index.js."
[[ -d "$cli_root/node_modules/commander" ]] || die "Downloaded package is missing runtime dependencies."
printf '%s\n' "$install_root" > "$cli_root/.apexcn-install-root"
printf '%s\n' "$bin_dir" > "$cli_root/.apexcn-bin-dir"
staged_entrypoint="$cli_root/dist/index.js"
chmod +x "$staged_entrypoint"
ln -s "$staged_entrypoint" "$tmp_dir/apexcn"
version="$("$tmp_dir/apexcn" --version)" || die "Staged launcher verification failed."

mkdir -p "$bin_dir"
launcher="$bin_dir/apexcn"
launcher_backup="$tmp_dir/apexcn.previous"
launcher_existed=false
if [[ -e "$launcher" || -L "$launcher" ]]; then
  cp -P "$launcher" "$launcher_backup"
  launcher_existed=true
fi
previous_root="$install_parent/.apexcn-cli-previous.$$"
[[ ! -e "$previous_root" && ! -L "$previous_root" ]] || die "Previous-install staging path already exists."
restore_previous_install() {
  rm -rf "$install_root"
  [[ ! -e "$previous_root" && ! -L "$previous_root" ]] || mv "$previous_root" "$install_root"
  rm -f "$launcher"
  [[ "$launcher_existed" == "false" ]] || cp -P "$launcher_backup" "$launcher"
}
if [[ -e "$install_root" || -L "$install_root" ]]; then
  mv "$install_root" "$previous_root"
fi
if ! mv "$stage_root" "$install_root"; then
  [[ ! -e "$previous_root" && ! -L "$previous_root" ]] || mv "$previous_root" "$install_root"
  die "Unable to switch to the verified installation."
fi
stage_root=""
cli_root="$install_root"
[[ -f "$cli_root/package.json" ]] || cli_root="$install_root/package"
cli_entrypoint="$cli_root/dist/index.js"
if ! ln -sfn "$cli_entrypoint" "$launcher"; then
  restore_previous_install
  die "Unable to switch the launcher to the verified installation."
fi
if ! installed_version="$("$launcher" --version)" || [[ "$installed_version" != "$version" ]]; then
  restore_previous_install
  die "Installed launcher verification failed."
fi
[[ ! -e "$previous_root" && ! -L "$previous_root" ]] || rm -rf "$previous_root"

for skill_root in "$skill_home/.agents/skills" "$skill_home/.codex/skills" "$skill_home/.config/opencode/skills"; do
  skill_target="$skill_root/apexcn-cli"
  rm -rf "$skill_target"
  mkdir -p "$skill_root"
  cp -R "$cli_root/agent-skill" "$skill_target"
done

resolved=""
if [[ "${APEXCN_CLI_INSTALL_ROOT:-$default_install_root}" == "$default_install_root" &&
      "${APEXCN_CLI_BIN_DIR:-$default_bin_dir}" == "$default_bin_dir" ]]; then
  resolved="$(command -v apexcn 2>/dev/null || true)"
fi
if [[ -n "$resolved" && "$resolved" != "$launcher" ]]; then
  managed_resolved=false
  if [[ -L "$resolved" && "$(readlink "$resolved")" == "$cli_entrypoint" ]]; then
    managed_resolved=true
  elif [[ -f "$resolved" ]] && grep -q 'dist/index.js' "$resolved"; then
    managed_resolved=true
  fi
  if [[ "$managed_resolved" == "true" && -w "$(dirname "$resolved")" ]]; then
    ln -sfn "$cli_entrypoint" "$resolved"
    log "Updated shell-resolved launcher: $resolved"
  else
    printf '[apexcn-cli] Add %s to PATH before older apexcn launchers.\n' "$bin_dir" >&2
  fi
fi

log "Installed apexcn-cli $version."
printf '\n'
printf 'apexcn-cli installation complete.\n\n'
printf 'Launcher:\n  %s\n\n' "$launcher"
printf 'Installed source:\n  %s\n\n' "$cli_root"
printf 'Manage this installation:\n'
printf '  bash "%s/scripts/lifecycle-agent.sh" upgrade\n' "$cli_root"
printf '  bash "%s/scripts/lifecycle-agent.sh" rollback --backup "<backup-path>" --yes\n' "$cli_root"
printf '  bash "%s/scripts/lifecycle-agent.sh" uninstall --yes\n\n' "$cli_root"
printf 'Authentication is configured after installation:\n'
printf '  apexcn -apikey "YOUR_API_KEY"\n'
printf '  apexcn me --json\n'
printf '\nIf your shell cannot find apexcn:\n  export PATH="%s:$PATH"\n' "$bin_dir"
