import Foundation

/// Runs one task per key and gives its result to everyone waiting on that key. A cancelled caller
/// stops waiting straight away; the task itself is cancelled when its last caller leaves.
final class SharedTasks<Value> {
  private struct Entry {
    let id: UUID
    let task: Task<Void, Never>
    var waiters: [UUID: CheckedContinuation<Value, Error>]
  }

  private let lock = NSLock()
  private var entries: [String: Entry] = [:]

  func value(for key: String, work: @escaping () async throws -> Value) async throws -> Value {
    let waiter = UUID()
    return try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { continuation in
        join(key, as: waiter, continuation, work: work)
      }
    } onCancel: {
      leave(key, waiter)
    }
  }

  private func join(
    _ key: String,
    as waiter: UUID,
    _ continuation: CheckedContinuation<Value, Error>,
    work: @escaping () async throws -> Value
  ) {
    lock.withLock {
      // Checked under the lock: if the caller is cancelled after this, leave() finds it registered.
      if Task.isCancelled {
        continuation.resume(throwing: CancellationError())
        return
      }
      if entries[key] != nil {
        entries[key]?.waiters[waiter] = continuation
        return
      }
      let id = UUID()
      let task = Task {
        let result: Result<Value, Error>
        do {
          result = .success(try await work())
        } catch {
          result = .failure(error)
        }
        finish(key, id, with: result)
      }
      entries[key] = Entry(id: id, task: task, waiters: [waiter: continuation])
    }
  }

  private func leave(_ key: String, _ waiter: UUID) {
    lock.withLock {
      guard let continuation = entries[key]?.waiters.removeValue(forKey: waiter) else {
        return
      }
      if entries[key]?.waiters.isEmpty == true {
        entries.removeValue(forKey: key)?.task.cancel()
      }
      continuation.resume(throwing: CancellationError())
    }
  }

  private func finish(_ key: String, _ id: UUID, with result: Result<Value, Error>) {
    lock.withLock {
      // An abandoned task can finish after a new one has started for the same key.
      guard entries[key]?.id == id, let entry = entries.removeValue(forKey: key) else {
        return
      }
      entry.waiters.values.forEach { $0.resume(with: result) }
    }
  }
}
