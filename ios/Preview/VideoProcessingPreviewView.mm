#import "VideoProcessingPreviewView.h"

#import <react/renderer/components/VideoProcessingSpec/ComponentDescriptors.h>
#import <react/renderer/components/VideoProcessingSpec/EventEmitters.h>
#import <react/renderer/components/VideoProcessingSpec/Props.h>
#import <react/renderer/components/VideoProcessingSpec/RCTComponentViewHelpers.h>
#import <react/utils/FollyConvert.h>

#if __has_include(<VideoProcessing/VideoProcessing-Swift.h>)
#import <VideoProcessing/VideoProcessing-Swift.h>
#else
#import "VideoProcessing-Swift.h"
#endif

using namespace facebook::react;

@interface VideoProcessingPreviewView () <RCTVideoProcessingPreviewViewProtocol>
@end

@implementation VideoProcessingPreviewView {
  VideoPreviewPlayer *_player;
}

+ (ComponentDescriptorProvider)componentDescriptorProvider
{
  return concreteComponentDescriptorProvider<VideoProcessingPreviewComponentDescriptor>();
}

+ (BOOL)shouldBeRecycled
{
  return NO;
}

- (instancetype)initWithFrame:(CGRect)frame
{
  if (self = [super initWithFrame:frame]) {
    _props = VideoProcessingPreviewShadowNode::defaultSharedProps();
    _player = [[VideoPreviewPlayer alloc] initWithFrame:self.bounds];
    self.contentView = _player;
    [self forwardEvents];
  }
  return self;
}

- (void)updateProps:(const Props::Shared &)props oldProps:(const Props::Shared &)oldProps
{
  const auto &previous = static_cast<const VideoProcessingPreviewProps &>(*_props);
  const auto &next = static_cast<const VideoProcessingPreviewProps &>(*props);

  _player.isMuted = next.muted;
  _player.isLooping = next.loop;
  if (previous.paused != next.paused) {
    _player.isPaused = next.paused;
  }
  if (previous.clip != next.clip || previous.output != next.output) {
    [_player showWithClip:convertFollyDynamicToId(next.clip) output:convertFollyDynamicToId(next.output)];
  }

  [super updateProps:props oldProps:oldProps];
}

- (void)handleCommand:(const NSString *)commandName args:(const NSArray *)args
{
  RCTVideoProcessingPreviewHandleCommand(self, commandName, args);
}

- (void)seek:(double)time
{
  [_player seekTo:time];
}

- (void)forwardEvents
{
  __weak VideoProcessingPreviewView *weakSelf = self;
  _player.onLoad = ^(double duration, NSInteger width, NSInteger height) {
    if (auto emitter = [weakSelf emitter]) {
      emitter->onPreviewLoad({.duration = duration, .width = (int)width, .height = (int)height});
    }
  };
  _player.onProgress = ^(double currentTime, double duration) {
    if (auto emitter = [weakSelf emitter]) {
      emitter->onPreviewProgress({.currentTime = currentTime, .duration = duration});
    }
  };
  _player.onEnd = ^{
    if (auto emitter = [weakSelf emitter]) {
      emitter->onPreviewEnd({});
    }
  };
  _player.onError = ^(NSString *code, NSString *message) {
    if (auto emitter = [weakSelf emitter]) {
      emitter->onPreviewError({.code = code.UTF8String, .message = message.UTF8String});
    }
  };
}

- (std::shared_ptr<const VideoProcessingPreviewEventEmitter>)emitter
{
  return std::static_pointer_cast<const VideoProcessingPreviewEventEmitter>(_eventEmitter);
}

@end
