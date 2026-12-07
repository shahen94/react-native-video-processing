import XCTest
@testable import VideoProcessing

final class CubeLutTests: XCTestCase {
  /// Maps (r, g, b) to (g, b, r).
  private let rotate = """
  LUT_3D_SIZE 2
  0 0 0
  0 0 1
  1 0 0
  1 0 1
  0 1 0
  0 1 1
  1 1 0
  1 1 1
  """

  func testReadsValuesInFileOrder() throws {
    let lut = try CubeLut.parse(rotate, label: "lut")

    XCTAssertEqual(lut.size, 2)
    let red = lut.index(red: 1, green: 0, blue: 0)
    XCTAssertEqual(Array(lut.values[red..<red + 3]), [0, 0, 1])
    let green = lut.index(red: 0, green: 1, blue: 0)
    XCTAssertEqual(Array(lut.values[green..<green + 3]), [1, 0, 0])
  }

  func testSkipsTitlesCommentsAndUnitDomains() throws {
    let text = "# made by hand\nTITLE \"rotate\"\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n\(rotate)"

    XCTAssertEqual(try CubeLut.parse(text, label: "lut").size, 2)
  }

  func testReadsResolveInputRangesAndByteOrderMarks() throws {
    let text = "\u{FEFF}" + rotate.replacingOccurrences(of: "SIZE 2", with: "SIZE 2\nLUT_3D_INPUT_RANGE 0.0 1.0")

    XCTAssertEqual(try CubeLut.parse(text, label: "lut").size, 2)
  }

  func testRejectsMalformedFiles() {
    let cases = [
      "LUT_1D_SIZE 2\n0 0 0\n1 1 1": "lut is a 1D LUT; only 3D LUTs are supported",
      "LUT_3D_SIZE 66": "lut has LUT_3D_SIZE 66; it must be between 2 and 65",
      "0 0 0": "lut has colour values before LUT_3D_SIZE",
      "LUT_3D_SIZE 2\n0 0 0": "lut has 1 colour values; LUT_3D_SIZE 2 needs 8",
      "LUT_3D_SIZE 2\n0 0": "lut has an unreadable line: 0 0",
      "DOMAIN_MAX 255 255 255\n\(rotate)": "lut uses DOMAIN_MAX 255 255 255; only 0–1 domains are supported",
      "LUT_3D_INPUT_RANGE 0 255\n\(rotate)": "lut uses LUT_3D_INPUT_RANGE 0 255; only 0–1 domains are supported",
    ]
    for (text, message) in cases {
      XCTAssertThrowsError(try CubeLut.parse(text, label: "lut")) { error in
        let failure = error as? VideoProcessingError
        XCTAssertEqual(failure?.code, VideoProcessingError.invalidOptionsCode, message)
        XCTAssertEqual(failure?.message, message)
      }
    }
  }
}
