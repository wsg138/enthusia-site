export function playerSkinUrl(player, size=64, view='head') {
  return '/api/player-skin?'+new URLSearchParams({player,size,view});
}
