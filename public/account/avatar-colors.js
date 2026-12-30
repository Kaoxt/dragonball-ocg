(() => {
  // Use the name shown alongside the avatar. Keep private login names out of public markup.
  const palette = ['#ca1033','#357fac','#8061b8','#388764','#ad702b','#32868e',
    '#ae5285','#536daf','#977331','#318879','#a65caa','#ba5742'];
  const icons = palette.map(color => 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 40 40">' +
    '<circle cx="20" cy="20" r="20" fill="' + color + '"/><g fill="white">' +
    '<circle cx="20" cy="13.5" r="5.2"/><path d="M9 26.7c0-3.5 6.6-6.1 11-6.1s11 2.6 11 6.1a14.3 14.3 0 0 1-22 0Z"/></g></svg>'
  ));
  window.DragonDefaultAvatar = name => {
    const key = String(name || '').normalize('NFKC').trim().toLowerCase();
    if (!key) return icons[0];
    let hash = 2166136261;
    for (const character of key) hash = Math.imul(hash ^ character.codePointAt(0), 16777619);
    return icons[(hash >>> 0) % icons.length];
  };
})();
