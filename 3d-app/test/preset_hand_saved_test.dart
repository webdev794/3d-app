// Preset cards on the open garment (FIXER40 30 Dec 2026, user: "Correct model
// should show in 'All designs', just fix it."): a preset saved by hand shows
// its picture for everyone on the open 3D model (a 3DEEZI one, drawn in a
// staff member's computer browser on the website), else its own still only
// when it was saved on that model, else its colours: never the still of
// another garment. Choosing it never brings another 3D model along.
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:three_deezi/app_controller.dart';
import 'package:three_deezi/widgets/studio_tools.dart';

import 'features_test.dart' show FakeStore;

const _png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGP4z8DAwMDAwMAAAAD//wMA9AH/AB0yv6kAAAAASUVORK5CYII=';

Map<String, dynamic> _tee({Map<String, dynamic> extra = const {}}) => {
  'id': 'my-abc',
  'name': 'Red tee',
  'mine': true,
  'team': false,
  'thumbnail': _png,
  'design': {
    'garment': 'tee',
    'main': '#d01818',
    'secondary': '#ffffff',
    'pattern': 'Chevron',
    'zoneColors': {'trainingTee': '#ffffff', 'lining': '#123456'},
  },
  ...extra,
};

Future<Widget> _shown(WidgetTester tester, Map preset, String model) async {
  await tester.pumpWidget(
    MaterialApp(
      home: SizedBox(
        width: 80,
        height: 80,
        child: TeamPresets.handSavedImage(preset, model),
      ),
    ),
  );
  return tester.widget(find.byType(SizedBox).first);
}

void main() {
  test('which presets are saved by hand', () {
    expect(TeamPresets.handSaved(_tee()), isTrue);
    expect(
      TeamPresets.handSaved({
        'id': 'team-x',
        'team': true,
        'pictures': <String, String>{},
        'design': {},
      }),
      isTrue,
    );
    expect(
      TeamPresets.handSaved({
        'id': 'rl-c02-01',
        'team': true,
        'sport': 'rugby-league',
        'thumbnail': 'https://x/media/presets/rl-c02-01.webp',
        'design': {},
      }),
      isFalse,
      reason: 'a design picture preset keeps its own picture',
    );
    expect(TeamPresets.savedOn(_tee()), 'tee.trainingTee');
  });

  testWidgets(
    'its picture for everyone on this model, while it loads its colours',
    (tester) async {
      final preset = _tee(
        extra: {
          'mine': false,
          'team': true,
          'pictures': {
            'cap.helmetModel':
                'https://x/media/presets/saved/team-abc/cap.helmetModel.webp?v=1',
          },
        },
      );
      await _shown(tester, preset, 'cap.helmetModel');
      final image = tester.widget<Image>(find.byType(Image));
      expect(
        (image.image as NetworkImage).url,
        contains('/saved/team-abc/cap.helmetModel.webp'),
      );
    },
  );

  testWidgets('its own still only on the model it was saved on, else colours', (
    tester,
  ) async {
    await _shown(tester, _tee(), 'tee.trainingTee');
    expect(tester.widget<Image>(find.byType(Image)).image, isA<MemoryImage>());
    await _shown(tester, _tee(), 'cap.helmetModel');
    expect(
      find.byType(Image),
      findsNothing,
      reason: 'never the T-shirt on the helmet',
    );
    expect(find.byType(DecoratedBox), findsWidgets);
  });

  test('choosing a preset saved on another model keeps the open model', () {
    final c = AppController(store: FakeStore());
    addTearDown(c.dispose);
    c.edit(() => c.zoneColors = {'rugbyJersey': '#32324c'});
    c.applyPreset(
      (_tee()['design'] as Map).cast<String, dynamic>(),
      id: 'my-abc',
    );
    expect(c.zoneColors['rugbyJersey'], '#32324c');
    expect(c.zoneColors.containsKey('trainingTee'), isFalse);
    expect(c.zoneColors['lining'], '#123456');
  });

  test(
    'YOUR DESIGN starts again on another garment, without its still, also after a preset',
    () {
      final c = AppController(store: FakeStore());
      addTearDown(c.dispose);
      c.edit(() => c.mainColor = const Color(0xff123456));
      expect(c.ownKit?.garment, 'Jersey');
      c.ownThumb = Uint8List.fromList([1, 2, 3]);
      c.applyPreset({'main': '#ff0000', 'pattern': 'Hoops'}, id: 'x');
      expect(
        c.ownKit?.mainColor,
        const Color(0xff123456),
        reason: 'kept while the preset is on',
      );
      c.edit(() => c.garment = 'Socks');
      expect(c.ownKit?.garment, 'Socks');
      expect(c.ownThumb, isNull, reason: 'never the jersey still on the socks');
      expect(c.ownOn, isTrue);
      c.edit(() => c.mainColor = const Color(0xff00ff00));
      expect(
        c.ownKit?.mainColor,
        const Color(0xff00ff00),
        reason: 'follows the socks again',
      );
    },
  );
}
