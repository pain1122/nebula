// Run from the signed-in local panel after the operator selects the approved package.
async function applySapibaArticlePilot(packageSha256, postIds) {
  if (location.origin !== "http://localhost:3000") {
    throw new Error("Use the local Checkupino panel.");
  }
  if (typeof packageSha256 !== "string" || !/^[a-f0-9]{64}$/.test(packageSha256)) {
    throw new Error("Enter the approved package SHA-256.");
  }

  const categories = new Map([
    [20295, 6],
    [20634, 8],
    [20743, 6],
    [21162, 6],
    [21220, 6],
    [21323, 6],
    [22204, 3],
    [22832, 6],
    [23799, 6],
    [23839, 6],
    [24288, 7],
  ]);
  if (!Array.isArray(postIds) || !postIds.length || new Set(postIds).size !== postIds.length
    || postIds.some((id) => !categories.has(id))) {
    throw new Error("Enter distinct approved WordPress pilot post IDs.");
  }
  const termIds = [...new Set(postIds.map((id) => categories.get(id)))];
  const items = [
    ...termIds.map((id) => ["category", id, "article-taxonomies"]),
    ...postIds.map((id) => ["post", id, "articles"]),
  ];

  async function readJson(path, item, body) {
    const headers = { Accept: "application/json" };
    if (body) {
      const cookie = document.cookie.split(/;\s*/u).find((value) => value.startsWith("XSRF-TOKEN="));
      if (!cookie) throw new Error("Sign in to the local panel to refresh the CSRF token.");
      headers["X-XSRF-TOKEN"] = decodeURIComponent(cookie.slice("XSRF-TOKEN=".length));
      headers["Content-Type"] = "application/json";
    }
    const response = await fetch(`http://localhost:8080${path}`, {
      method: body ? "POST" : "GET",
      credentials: "include",
      redirect: "error",
      cache: "no-store",
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw new Error(`${item} returned HTTP ${response.status}.`);
    const envelope = await response.json();
    if (envelope.success !== true || !envelope.data?.import) {
      throw new Error(`${item} did not return an import status.`);
    }
    return envelope.data;
  }

  const results = [];
  for (const [kind, id, resource] of items) {
    const path = `/api/admin/${resource}`;
    const sourceKey = `sapiba-profile-wordpress:${kind}:${id}`;
    const reference = { package_sha256: packageSha256, source_key: sourceKey };
    const context = await readJson(`${path}/write-context?${new URLSearchParams(reference)}`, sourceKey);
    let status = context.import;
    if (status.outcome !== "applied") {
      if (status.outcome !== "pending" || status.eligible !== true || typeof context.revision !== "string") {
        throw new Error(`${sourceKey} is blocked: ${status.reason}.`);
      }
      status = (await readJson(path, sourceKey, {
        expected_revision: context.revision,
        confirmed: true,
        reason: "Authorized Sapiba WordPress draft import",
        import: reference,
      })).import;
    }
    if (status.outcome !== "applied" || !status.target?.public_id) {
      throw new Error(`${sourceKey} did not return a committed native ID.`);
    }
    results.push({ source_key: sourceKey, ...status.target });
    console.info(results.at(-1));
  }
  return results;
}
