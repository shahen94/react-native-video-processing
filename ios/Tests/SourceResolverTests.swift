import XCTest
@testable import VideoProcessing

final class SourceResolverTests: XCTestCase {
  private var resolver: SourceResolver!
  private var source: String!

  override func setUp() {
    resolver = makeResolver()
    source = "https://example.test/\(UUID().uuidString)/clip.mp4"
    StubProtocol.reset()
  }

  func testParallelCallersShareOneDownload() async throws {
    let calls = startCalls(8)
    try await waitForCallers()
    StubProtocol.release()

    var urls: Set<URL> = []
    for call in calls {
      urls.insert(try await call.value)
    }

    XCTAssertEqual(StubProtocol.requestCount, 1)
    XCTAssertEqual(urls.count, 1)
    XCTAssertEqual(try Data(contentsOf: try XCTUnwrap(urls.first)), StubProtocol.body)
  }

  func testLaterCallersGetTheStoredFile() async throws {
    StubProtocol.release()

    let first = try await resolver.resolve(source)
    let second = try await resolver.resolve(source)

    XCTAssertEqual(first, second)
    XCTAssertEqual(StubProtocol.requestCount, 1)
  }

  func testReplacesACopyFromAnEarlierLaunch() async throws {
    StubProtocol.release()
    let stored = try await resolver.resolve(source)
    try Data("stale".utf8).write(to: stored)

    let url = try await makeResolver().resolve(source)

    XCTAssertEqual(url, stored)
    XCTAssertEqual(try Data(contentsOf: url), StubProtocol.body)
  }

  func testACancelledCallerLeavesTheOthersWaiting() async throws {
    let calls = startCalls(2)
    try await waitForCallers()

    calls[0].cancel()
    await assertCancelled(calls[0])
    StubProtocol.release()

    let url = try await calls[1].value
    XCTAssertEqual(try Data(contentsOf: url), StubProtocol.body)
    XCTAssertEqual(StubProtocol.requestCount, 1)
  }

  func testTheDownloadStopsWithItsLastCaller() async throws {
    let calls = startCalls(2)
    try await waitForCallers()

    calls.forEach { $0.cancel() }
    for call in calls {
      await assertCancelled(call)
    }

    try await waitUntil { StubProtocol.stopCount == 1 }
  }

  func testParallelCallersShareAFailureAndTheNextCallRetries() async throws {
    StubProtocol.status = 503
    let calls = startCalls(4)
    try await waitForCallers()
    StubProtocol.release()

    for call in calls {
      do {
        _ = try await call.value
        XCTFail("Expected the download to fail")
      } catch {
        XCTAssertEqual((error as? VideoProcessingError)?.code, VideoProcessingError.sourceCode)
      }
    }
    XCTAssertEqual(StubProtocol.requestCount, 1)

    StubProtocol.status = 200
    let url = try await resolver.resolve(source)
    XCTAssertEqual(try Data(contentsOf: url), StubProtocol.body)
  }

  private func makeResolver() -> SourceResolver {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [StubProtocol.self]
    return SourceResolver(session: URLSession(configuration: configuration))
  }

  private func startCalls(_ count: Int) -> [Task<URL, Error>] {
    (0..<count).map { _ in Task { [resolver, source] in try await resolver!.resolve(source!) } }
  }

  /// The stub holds its reply back, so a short wait is enough for every caller to have joined.
  private func waitForCallers() async throws {
    try await waitUntil { StubProtocol.requestCount > 0 }
    try await Task.sleep(nanoseconds: 200_000_000)
  }

  private func waitUntil(_ condition: () -> Bool) async throws {
    for _ in 0..<200 where !condition() {
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    XCTAssertTrue(condition())
  }

  private func assertCancelled(_ call: Task<URL, Error>) async {
    do {
      _ = try await call.value
      XCTFail("Expected the call to be cancelled")
    } catch {
      XCTAssertTrue(error is CancellationError, "\(error)")
    }
  }
}

/// Answers every request with `body`, once `release()` has been called.
private final class StubProtocol: URLProtocol {
  static let body = Data((0..<300_000).map { UInt8($0 % 251) })

  private static let lock = NSLock()
  private static var isReleased = false
  private static var waiting: [StubProtocol] = []
  private static var requests = 0
  private static var stops = 0
  private static var currentStatus = 200

  static var requestCount: Int { lock.withLock { requests } }
  static var stopCount: Int { lock.withLock { stops } }
  static var status: Int {
    get { lock.withLock { currentStatus } }
    set { lock.withLock { currentStatus = newValue } }
  }

  static func reset() {
    lock.withLock {
      isReleased = false
      waiting = []
      requests = 0
      stops = 0
      currentStatus = 200
    }
  }

  static func release() {
    let held = lock.withLock {
      isReleased = true
      defer { waiting = [] }
      return waiting
    }
    held.forEach { $0.reply() }
  }

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    let canReply = Self.lock.withLock {
      Self.requests += 1
      if !Self.isReleased {
        Self.waiting.append(self)
      }
      return Self.isReleased
    }
    if canReply {
      reply()
    }
  }

  override func stopLoading() {
    Self.lock.withLock { Self.stops += 1 }
  }

  private func reply() {
    let response = HTTPURLResponse(url: request.url!, statusCode: Self.status, httpVersion: nil, headerFields: nil)!
    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Self.body)
    client?.urlProtocolDidFinishLoading(self)
  }
}
