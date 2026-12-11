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
];

/// The name of a kit's 3D model in the PRESETS pictures (client 11 Dec: the
/// preset circles show the garment being designed, not a T-shirt): its
/// viewer garment id and its model flags, sorted, joined by dots (a choice
/// such as fbV left out), e.g. 'fullkit.bballBand.bballSinglet'. The
/// website's presetPictureKey (modelFlags.ts) makes the same name.
String presetPictureKey(String garmentId, Map<String, String> zoneColors) {
  final flags = [
    for (final f in modelFlags)
      if (!_choiceOf.containsKey(f) && zoneColors[f] != null) f,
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
