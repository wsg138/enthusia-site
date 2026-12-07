(function (root) {
  "use strict";

  const minotarHeadUrlPattern = /^https:\/\/minotar\.net\/helm\/[A-Za-z0-9._%+-]+\/96\.png$/;
  const capturedHeadUrlPattern = /^https:\/\/market-api\.enthusia\.info\/v1\/player-heads\/[0-9a-f]{64}\.png$/;

  function ownerHeadUrl(owner) {
    if (owner?.type !== "PLAYER") return null;
    const url = owner?.avatarUrl;
    if (typeof url !== "string" || url.length > 2048) return null;
    return minotarHeadUrlPattern.test(url) || capturedHeadUrlPattern.test(url) ? url : null;
  }

  function playerSkinUrl(owner) {
    if (owner?.type !== "PLAYER") return null;
    const id = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(owner.id) ? owner.id : owner.name;
    return id ? "/api/player-skin?" + new URLSearchParams({player:id,size:82}) : null;
  }

  root.EnthusiaMarketOwnerUrl = Object.freeze({ ownerHeadUrl, playerSkinUrl });
})(typeof window === "undefined" ? globalThis : window);
