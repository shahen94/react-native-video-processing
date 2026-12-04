import XCTest
@testable import VideoProcessing

/// Runs the cases in test/plan-cases.json, which the Android tests run too.
final class PlanMathTests: XCTestCase {
  private var cases: [String: Any] = [:]

  override func setUpWithError() throws {
    let url = try XCTUnwrap(
      Bundle(for: PlanMathTests.self).url(forResource: "plan-cases", withExtension: "json"),
      "plan-cases.json is missing from the test bundle"
    )
    cases = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
  }

  func testOutputSize() throws {
    for testCase in try group("outputSize") {
      let frame = try ints(testCase, "frame")
      let max = try XCTUnwrap(testCase["max"] as? [Any])
      let expected = try ints(testCase, "expected")

      let (width, height) = PlanMath.outputSize(
        frameWidth: frame[0], frameHeight: frame[1],
        maxWidth: optionalInt(max[0]), maxHeight: optionalInt(max[1])
      )

      XCTAssertEqual([width, height], expected, name(testCase))
    }
  }

  func testDefaultBitrate() throws {
    for testCase in try group("defaultBitrate") {
      let source = try XCTUnwrap(testCase["source"] as? [String: Any])
      let output = try ints(testCase, "output")

      let bitrate = PlanMath.defaultBitrate(
        sourceBitrate: try double(source, "bitrate"),
        sourceWidth: try int(source, "width"),
        sourceHeight: try int(source, "height"),
        sourceFrameRate: try double(source, "frameRate"),
        outputWidth: output[0],
        outputHeight: output[1]
      )

      XCTAssertEqual(bitrate, try int(testCase, "expected"), name(testCase))
    }
  }

  func testTimeRange() throws {
    for testCase in try group("timeRange") {
      let compute = {
        try PlanMath.timeRange(
          label: "segments[0]",
          start: self.optionalDouble(testCase["start"]),
          end: self.optionalDouble(testCase["end"]),
          duration: try self.double(testCase, "duration")
        )
      }

      if let expectedCode = testCase["error"] as? String {
        XCTAssertThrowsError(try compute(), name(testCase)) { error in
          XCTAssertEqual((error as? VideoProcessingError)?.code, expectedCode, self.name(testCase))
        }
      } else {
        let (start, end) = try compute()
        let expected = try XCTUnwrap(testCase["expected"] as? [Double])
        XCTAssertEqual([start, end], expected, name(testCase))
      }
    }
  }

  func testCrop() throws {
    for testCase in try group("crop") {
      let crop = try ints(testCase, "crop")
      let frame = try ints(testCase, "frame")
      let check = {
        try PlanMath.checkCrop(
          label: "segments[0]",
          crop: CropRect(x: crop[0], y: crop[1], width: crop[2], height: crop[3]),
          frameWidth: frame[0],
          frameHeight: frame[1]
        )
      }

      if let expectedCode = testCase["error"] as? String {
        XCTAssertThrowsError(try check(), name(testCase)) { error in
          XCTAssertEqual((error as? VideoProcessingError)?.code, expectedCode, self.name(testCase))
        }
      } else {
        XCTAssertNoThrow(try check(), name(testCase))
      }
    }
  }

  private func group(_ key: String) throws -> [[String: Any]] {
    try XCTUnwrap(cases[key] as? [[String: Any]], "missing case group \(key)")
  }

  private func name(_ testCase: [String: Any]) -> String {
    testCase["name"] as? String ?? "unnamed case"
  }

  private func int(_ object: [String: Any], _ key: String) throws -> Int {
    try XCTUnwrap((object[key] as? NSNumber)?.intValue, "\(name(object)): \(key)")
  }

  private func double(_ object: [String: Any], _ key: String) throws -> Double {
    try XCTUnwrap((object[key] as? NSNumber)?.doubleValue, "\(name(object)): \(key)")
  }

  private func ints(_ object: [String: Any], _ key: String) throws -> [Int] {
    try XCTUnwrap((object[key] as? [NSNumber])?.map(\.intValue), "\(name(object)): \(key)")
  }

  private func optionalInt(_ value: Any?) -> Int? {
    (value as? NSNumber)?.intValue
  }

  private func optionalDouble(_ value: Any?) -> Double? {
    (value as? NSNumber)?.doubleValue
  }
}
