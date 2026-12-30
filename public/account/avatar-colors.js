(() => {
  // Use the name shown alongside the avatar. Keep private login names out of public markup.
  const palette = ['#ca1033','#357fac','#8061b8','#388764','#ad702b','#32868e',
    '#ae5285','#536daf','#977331','#318879','#a65caa','#ba5742'];
  window.DragonDefaultAvatar = name => {
    const key = String(name || '').normalize('NFKC').trim().toLowerCase();
    let hash = 2166136261;
    for (const character of key) hash = Math.imul(hash ^ character.codePointAt(0), 16777619);
    const color = palette[key ? (hash >>> 0) % palette.length : 0];
    // Limit SVG text to one letter or digit, even if uppercasing expands it.
    const initial = key.toUpperCase().match(/[\p{L}\p{N}]/u)?.[0] || '?';
    return 'data:image/svg+xml,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 40 40">' +
      '<circle cx="20" cy="20" r="20" fill="' + color + '"/>' +
      '<text x="20" y="29.5" text-anchor="middle" fill="white" font-family="Arial,Helvetica,sans-serif" font-size="27" font-weight="400">' +
      initial + '</text></svg>'
    );
  };
})();
