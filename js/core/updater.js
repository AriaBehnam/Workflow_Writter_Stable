/* Checks a public GitHub repository for a newer version of this extension.
   1. The latest GitHub release (tag like v1.2.0), if the repo has releases.
   2. Otherwise manifest.json on the default branch.
   An extension cannot replace its own files, so the result is a download link;
   the user swaps the folder and presses "Reload extension". */
(function (root) {
  "use strict";

  function parseRepo(input) {
    const s = String(input || "").trim().replace(/\.git$/, "").replace(/\/+$/, "");
    const m = s.match(/github\.com\/([\w.-]+)\/([\w.-]+)/i) || s.match(/^([\w.-]+)\/([\w.-]+)$/);
    return m ? { owner: m[1], repo: m[2] } : null;
  }

  function isNewer(a, b) {
    const pa = String(a).replace(/^v/i, "").split(".").map((x) => parseInt(x, 10) || 0);
    const pb = String(b).replace(/^v/i, "").split(".").map((x) => parseInt(x, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || 0;
      const y = pb[i] || 0;
      if (x !== y) return x > y;
    }
    return false;
  }

  function currentVersion() {
    try {
      return chrome.runtime.getManifest().version;
    } catch (e) {
      return "dev";
    }
  }

  async function fetchLatest(repoInput) {
    const r = parseRepo(repoInput);
    if (!r) throw new Error("Enter the repository as owner/name or as its GitHub link.");
    const web = "https://github.com/" + r.owner + "/" + r.repo;

    const rel = await fetch("https://api.github.com/repos/" + r.owner + "/" + r.repo + "/releases/latest", {
      headers: { Accept: "application/vnd.github+json" },
      cache: "no-store"
    });
    if (rel.ok) {
      const j = await rel.json();
      const zip = (j.assets || []).find((a) => /\.zip$/i.test(a.name));
      return {
        version: String(j.tag_name || "").replace(/^v/i, ""),
        notes: j.name && j.name !== j.tag_name ? j.name : "",
        page: j.html_url || web + "/releases/latest",
        zip: zip ? zip.browser_download_url : j.zipball_url,
        source: "release"
      };
    }
    if (rel.status === 403) throw new Error("GitHub rate limit reached. Try again in an hour.");
    if (rel.status !== 404) throw new Error("GitHub answered " + rel.status + ".");

    // No releases (or no such repo): read the version from manifest.json on the default branch.
    const man = await fetch("https://raw.githubusercontent.com/" + r.owner + "/" + r.repo + "/HEAD/manifest.json", { cache: "no-store" });
    if (!man.ok) throw new Error("Repository not found, or it has no release and no manifest.json. Is it public?");
    const m = await man.json();
    if (!m.version) throw new Error("manifest.json in the repository has no version.");
    return { version: String(m.version), notes: "", page: web, zip: web + "/archive/HEAD.zip", source: "branch" };
  }

  async function check(repoInput) {
    const latest = await fetchLatest(repoInput);
    const current = currentVersion();
    return { current, latest, newer: current !== "dev" && isNewer(latest.version, current) };
  }

  const api = { parseRepo, isNewer, currentVersion, fetchLatest, check };
  root.WF = root.WF || {};
  root.WF.updater = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
