import CoreImage
import Metal

/// Runs a translated effect shader as one Core Image step. SPIRV-Cross emits ordinary Metal
/// fragment functions, which CIImageProcessorKernel can draw with, unlike CIKernel's own signature.
final class ShaderKernel: CIImageProcessorKernel {
  /// Core Image hands kernels Metal textures with the image's top row first.
  private static let textureRowZeroIsTop = true

  static func apply(_ shader: ShaderEffect, to image: CIImage, time: Double) throws -> CIImage {
    try apply(
      withExtent: image.extent,
      inputs: [image],
      arguments: [Argument.shader: shader, Argument.extent: image.extent, Argument.time: time]
    )
  }

  override class func roi(forInput input: Int32, arguments: [String: Any]?, outputRect: CGRect) -> CGRect {
    arguments?[Argument.extent] as? CGRect ?? outputRect
  }

  override class func process(
    with inputs: [CIImageProcessorInput]?,
    arguments: [String: Any]?,
    output: CIImageProcessorOutput
  ) throws {
    guard
      let shader = arguments?[Argument.shader] as? ShaderEffect,
      let extent = arguments?[Argument.extent] as? CGRect,
      let time = arguments?[Argument.time] as? Double,
      let source = inputs?.first?.metalTexture,
      let destination = output.metalTexture,
      let commandBuffer = output.metalCommandBuffer
    else {
      throw VideoProcessingError.processing("Core Image did not provide Metal textures for a shader effect")
    }
    let pipeline = try PipelineCache.shared.pipeline(
      for: shader, device: commandBuffer.device, pixelFormat: destination.pixelFormat
    )

    let pass = MTLRenderPassDescriptor()
    pass.colorAttachments[0].texture = destination
    pass.colorAttachments[0].loadAction = .dontCare
    pass.colorAttachments[0].storeAction = .store
    guard let encoder = commandBuffer.makeRenderCommandEncoder(descriptor: pass) else {
      throw VideoProcessingError.processing("Cannot encode shader \(shader.id)")
    }
    var quad = quadVertices(region: output.region, extent: extent)
    var frame: [Float] = [
      Float(extent.width), Float(extent.height),
      Float(1 / extent.width), Float(1 / extent.height),
      Float(time), textureRowZeroIsTop ? 0 : 1, 0, 0,
    ]
    encoder.setRenderPipelineState(pipeline.state)
    encoder.setVertexBytes(&quad, length: MemoryLayout<SIMD4<Float>>.stride * quad.count, index: 0)
    encoder.setFragmentTexture(source, index: 0)
    encoder.setFragmentSamplerState(pipeline.sampler, index: 0)
    encoder.setFragmentBytes(&frame, length: MemoryLayout<Float>.stride * frame.count, index: 1)
    if !shader.params.isEmpty {
      encoder.setFragmentBytes(shader.params, length: MemoryLayout<Float>.stride * shader.params.count, index: 2)
    }
    encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
    encoder.endEncoding()
  }

  /// Corners of the output tile as (clip x, clip y, uv x, uv y). `uv` runs from the image's top left
  /// to its bottom right; Core Image's own coordinates start at the bottom left.
  private static func quadVertices(region: CGRect, extent: CGRect) -> [SIMD4<Float>] {
    [(-1, -1), (1, -1), (-1, 1), (1, 1)].map { (clipX: Float, clipY: Float) in
      let topEdge = textureRowZeroIsTop ? clipY : -clipY
      let x = region.minX + CGFloat(clipX + 1) / 2 * region.width
      let y = region.minY + CGFloat(topEdge + 1) / 2 * region.height
      let u = (x - extent.minX) / extent.width
      let v = (extent.maxY - y) / extent.height
      return SIMD4(clipX, clipY, Float(u), Float(v))
    }
  }
}

private enum Argument {
  static let shader = "shader"
  static let extent = "extent"
  static let time = "time"
}

/// Compiling Metal source takes milliseconds, so pipelines are built once per shader and format.
private final class PipelineCache {
  static let shared = PipelineCache()

  struct Pipeline {
    let state: MTLRenderPipelineState
    let sampler: MTLSamplerState
  }

  private let lock = NSLock()
  private var pipelines: [String: Pipeline] = [:]
  private var vertexFunctions: [ObjectIdentifier: MTLFunction] = [:]

  func pipeline(for shader: ShaderEffect, device: MTLDevice, pixelFormat: MTLPixelFormat) throws -> Pipeline {
    lock.lock()
    defer { lock.unlock() }
    let key = "\(shader.id)/\(pixelFormat.rawValue)/\(device.registryID)"
    if let cached = pipelines[key] {
      return cached
    }
    let descriptor = MTLRenderPipelineDescriptor()
    descriptor.vertexFunction = try vertexFunction(device)
    descriptor.fragmentFunction = try compile(shader.msl, function: "main0", device: device, label: shader.id)
    descriptor.colorAttachments[0].pixelFormat = pixelFormat
    let sampler = MTLSamplerDescriptor()
    sampler.minFilter = .linear
    sampler.magFilter = .linear
    sampler.sAddressMode = .clampToEdge
    sampler.tAddressMode = .clampToEdge
    guard let samplerState = device.makeSamplerState(descriptor: sampler) else {
      throw VideoProcessingError.processing("Cannot create a sampler for shader \(shader.id)")
    }
    do {
      let pipeline = Pipeline(state: try device.makeRenderPipelineState(descriptor: descriptor), sampler: samplerState)
      pipelines[key] = pipeline
      return pipeline
    } catch {
      throw VideoProcessingError.processing("Cannot build a pipeline for shader \(shader.id)", error)
    }
  }

  private func vertexFunction(_ device: MTLDevice) throws -> MTLFunction {
    let key = ObjectIdentifier(device)
    if let cached = vertexFunctions[key] {
      return cached
    }
    let function = try compile(Self.vertexSource, function: "rnvpEffectVertex", device: device, label: "vertex")
    vertexFunctions[key] = function
    return function
  }

  private func compile(_ source: String, function: String, device: MTLDevice, label: String) throws -> MTLFunction {
    do {
      let library = try device.makeLibrary(source: source, options: nil)
      guard let compiled = library.makeFunction(name: function) else {
        throw VideoProcessingError.processing("Shader \(label) has no function \(function)")
      }
      return compiled
    } catch let error as VideoProcessingError {
      throw error
    } catch {
      throw VideoProcessingError.processing("Cannot compile shader \(label): \(error.localizedDescription)", error)
    }
  }

  /// `vUv` at location 0 is the varying the generated fragment shaders read.
  private static let vertexSource = """
  #include <metal_stdlib>
  using namespace metal;

  struct EffectVertex {
    float4 position [[position]];
    float2 vUv [[user(locn0)]];
  };

  vertex EffectVertex rnvpEffectVertex(uint id [[vertex_id]], constant float4 *quad [[buffer(0)]]) {
    EffectVertex out;
    out.position = float4(quad[id].xy, 0.0, 1.0);
    out.vUv = quad[id].zw;
    return out;
  }
  """
}
