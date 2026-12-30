import 'package:flutter_test/flutter_test.dart';
import 'package:three_deezi/widgets/kit_viewer_3d.dart';

// FIXER44 30 Dec (user: the app uses the website's painted colour areas): the
// 3D viewer page is told the website's maps folder in its address.
void main() {
  test('the website maps folder goes in the viewer address', () {
    expect(
      viewerMapsQuery('https://testcaresortwork.co.in/3deez'),
      '&maps=https%3A%2F%2Ftestcaresortwork.co.in%2F3deez%2Fmedia%2Fmodel-maps%2F',
    );
    expect(
      viewerMapsQuery('http://127.0.0.1:8088'),
      '&maps=http%3A%2F%2F127.0.0.1%3A8088%2Fmedia%2Fmodel-maps%2F',
    );
  });

  test('no website: no maps, each model keeps its own areas', () {
    expect(viewerMapsQuery(''), '');
    expect(viewerMapsQuery('file:///x'), '');
  });

  test('a quote never reaches the viewer address', () {
    expect(viewerMapsQuery("https://a.example/it's"), isNot(contains("'")));
  });
}
