import 'package:flutter_test/flutter_test.dart';
import 'package:three_deezi/app_controller.dart';
import 'package:three_deezi/design_sheet.dart';
import 'package:three_deezi/player_shot.dart';

// The American football jersey's own inner-neck colour is listed in the
// design sheet's PARTS and the player picture's part lines, as the website.
void main() {
  test('inner neck colour is listed', () {
    final c = AppController();
    c.parts = {
      'collar': {'colour': '#f4c51d'},
      'innerNeck': {'colour': '#123456'},
    };
    expect(sheetParts(c), ['collar', 'innerNeck']);
    expect(partColourLines(c), contains('inner neck: #123456'));
  });
  test('a full kit: the inner neck right after the top, before the shorts', () {
    final c = AppController();
    c.parts = {
      'shortsHem': {'colour': '#000000'},
      'innerNeck': {'colour': '#123456'},
      'hem': {'colour': '#ffffff'},
    };
    expect(sheetParts(c), ['hem', 'innerNeck', 'shortsHem']);
  });
  test('no inner neck colour: nothing extra', () {
    final c = AppController();
    c.parts = {
      'collar': {'colour': '#f4c51d'},
    };
    expect(sheetParts(c), ['collar']);
  });
}
