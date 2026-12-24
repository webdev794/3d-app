/// The ready-made 3D models (Tripo, 2026-11-13), as the website's
/// modelFlags.ts: a tile shows its garment on its own model by a flag in its
/// look's zoneColors. The flag is the garment's choice, not a colour the
/// customer picks: presets, resets and other looks that clear zoneColors keep
/// it, so the model (and its neck choices) stays. Add each new model's flag
/// here and in website/resources/js/modelFlags.ts.
const modelFlags = [
  'bballSinglet',
  'bballBand',
  'rlShorts',
  'rlSocks',
  'fbJersey',
  'fbV',
  'scJersey',
  'netballBib',
  'aflGuernsey',
  'trainingShorts',
  'womenRugbyShorts',
  'trackPants',
  'womenLeggings',
  'fitnessBottoms',
  'tsPants',
  'poloShirt',
  'trainingTee',
  'fitnessTop',
  'rashGuard',
  'rugbyJersey',
  'poloZip',
  'rugbyVJersey',
  'trainingSinglet',
  'bballHoodie',
  'fishingHoodie',
  'womenRugbyJersey',
  'tsJacket',
  'tjModel',
  'tpModel',
  'baseballJersey',
  'afJersey',
  'hoodedTee',
  'waterproofJacket',
  'windbreakerJacket',
  'womenFootballJersey',
  'zipHoodie',
  'sweatshirt',
  'sleevelessHoodie',
  'longsleevePolo',
  'lsTee',
  'womenTee',
  'raglanLs',
  'womenSinglet',
  'cyclingJersey',
  'mtbJersey',
  'compressionPants',
  'pufferVest',
  'sportsBra',
  'womenShorts',
  'swimShorts',
  'menTights',
  'varsityJacket',
  'runningShorts',
  'womenFootballShorts',
  'afPants',
  'raglanTee',
  'raglanHoodie',
  'womenWindbreaker',
  'capModel',
  'beanieModel',
  'bucketModel',
  'tennisSkirt',
  'fightShorts',
  'pufferJacket',
  'muaythaiShorts',
  'helmetModel',
  'footballShorts',
  'varsityHoodie',
  'poloPocket',
  'lsPoloZip',
  // (FIXER38 24 Dec) Not a model: the School Leavers' Button-up leavers
  // jersey's own buttons on the long-sleeve polo, kept like a model through
  // presets and resets and back with its tile; the preset pictures leave it
  // out.
  'placketButtons',
];

/// The garments whose ready-made model shows with no model flag (the
/// viewer's `wide` models and the netball dress's own; the website's garment
/// ids), as the website's FLAGLESS_MODEL_GARMENTS (modelFlags.ts): on them a
/// design with no flag is on that model, not on a made shape.
const flaglessModelGarments = {
  'polo',
  'pocketpolo',
  'tee',
  'hoodie',
  'ziphoodie',
  'varsity',
  'cap',
  'beanie',
  'bucket-hat',
  'shorts',
  'skirt',
  'netball-dress',
};

/// The name of a kit's 3D model in the PRESETS pictures (client 11 Dec: the
/// preset circles show the garment being designed, not a T-shirt): its
/// viewer garment id and its model flags, sorted, joined by dots (a choice
/// such as fbV, and placketButtons, left out), e.g.
/// 'fullkit.bballBand.bballSinglet'. The website's presetPictureKey
/// (modelFlags.ts) makes the same name.
String presetPictureKey(String garmentId, Map<String, String> zoneColors) {
  final flags = [
    for (final f in modelFlags)
      if (!_choiceOf.containsKey(f) &&
          f != 'placketButtons' &&
          zoneColors[f] != null)
        f,
  ]..sort();
  return [garmentId, ...flags].join('.');
}

/// [next] zoneColors with the model flags of [was] it lacks put back.
Map<String, String> keepModelFlags(
  Map<String, String> was,
  Map<String, String> next,
) => {
  ...next,
  for (final key in modelFlags)
    if (was[key] != null && !next.containsKey(key)) key: was[key]!,
};

/// Flags that are a choice made on a model rather than a model (kept while
/// that model is on): the Rugby League jersey's V.
const _choiceOf = {'fbV': 'fbJersey'};

/// A design opened on its tile (client 2026-11-17, 571.png: a saved Football
/// jersey kept the Rugby League jersey's model flag, so the Studio showed that
/// jersey), as the website's withTileModel: the tile's model flags win. Model
/// flags the tile doesn't have go (a choice such as fbV stays with its model)
/// and the tile's flags the design lacks come back. [tileColours]: the tile
/// look's zoneColors. Null when nothing changes.
Map<String, String>? withTileModel(
  Map<String, String> zoneColors,
  Map<String, dynamic> tileColours,
) {
  final flags = [
    for (final f in modelFlags)
      if (tileColours[f] is String) f,
  ];
  final out = {...zoneColors};
  var changed = false;
  for (final f in modelFlags) {
    final parent = _choiceOf[f];
    final wanted =
        flags.contains(f) || (parent != null && flags.contains(parent));
    if (!wanted && out.containsKey(f)) {
      out.remove(f);
      changed = true;
    }
    if (flags.contains(f) && out[f] == null) {
      out[f] = tileColours[f] as String;
      changed = true;
    }
  }
  return changed ? out : null;
}

/// (23 Dec 2026, the user: "A red Primary must turn the body red".) The tile
/// looks of these jackets and the Netball dress used to fix the body colour
/// (zoneColors 'body'), so the Primary left the body as it was; their looks now give the Primary that colour instead
/// (sports_catalog.dart). A design saved before still holds the fixed body.
/// Opened on its tile it changes once to the new way
/// (AppController.applyTileModel), as the website's withPrimaryBody
/// (modelFlags.ts): when its body is the old look's body colour (a body the
/// customer chose stays), the tile no longer fixes the body and the tile's
/// Primary is that colour, the Primary takes it (the same look) and the fixed
/// body goes. Each old look: (the website's garment id, the tile's model flag
/// (null: any), its old body colour, its old Primary). (24 Dec, -762 tester: a
/// design whose customer had chosen their own Primary lost it: only a design
/// whose Primary is still the old look's Primary, or already the body colour,
/// changes.)
const _oldBody = [
  ('trackjacket', 'waterproofJacket', '#24272b', '#27282a'),
  ('trackjacket', 'windbreakerJacket', '#24272b', '#27282a'),
  ('trackjacket', 'tjModel', '#1d2123', '#27282a'),
  ('trackjacket', 'tsJacket', '#1d2123', '#27282a'),
  ('trackjacket', 'pufferVest', '#a82828', '#a82828'),
  ('trackjacket', 'pufferJacket', '#e8642e', '#e8642e'),
  ('netball-dress', null, '#30508a', '#30508a'),
];

/// The Primary colour a saved design on this tile takes instead of its fixed
/// body (see [_oldBody]), or null when it keeps its body. [garmentId]: the
/// website's garment id ('trackjacket'); [tileLook]: the tile's look (main,
/// zoneColors); [designMain]: the design's own Primary ('#rrggbb').
String? primaryBodyOf(
  String? garmentId,
  Map<String, String> zoneColors,
  Map<String, dynamic> tileLook,
  String designMain,
) {
  final body = zoneColors['body']?.toLowerCase();
  final prim = designMain.toLowerCase();
  final main = tileLook['main'];
  final own = tileLook['zoneColors'];
  final tile = own is Map ? own : const {};
  if (body == null || main is! String || main.toLowerCase() != body) {
    return null;
  }
  if (tile['body'] is String) return null;
  for (final (garment, flag, was, wasMain) in _oldBody) {
    if (garment == garmentId &&
        was == body &&
        (prim == wasMain || prim == body) &&
        (flag == null || tile[flag] is String)) {
      return main;
    }
  }
  return null;
}
