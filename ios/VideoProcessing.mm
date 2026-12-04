#import "VideoProcessing.h"

#if __has_include(<VideoProcessing/VideoProcessing-Swift.h>)
#import <VideoProcessing/VideoProcessing-Swift.h>
#else
#import "VideoProcessing-Swift.h"
#endif

@implementation VideoProcessing {
  VideoProcessingImpl *_impl;
}

- (instancetype)init
{
  if (self = [super init]) {
    _impl = [VideoProcessingImpl new];
    __weak VideoProcessing *weakSelf = self;
    _impl.onProgress = ^(NSString *jobId, double progress) {
      [weakSelf emitOnProgress:@{@"jobId" : jobId, @"progress" : @(progress)}];
    };
  }
  return self;
}

- (void)getVideoInfo:(NSString *)source
             resolve:(RCTPromiseResolveBlock)resolve
              reject:(RCTPromiseRejectBlock)reject
{
  [_impl getVideoInfo:source resolve:resolve reject:reject];
}

- (void)getThumbnails:(NSString *)source
                times:(NSArray *)times
              options:(NSDictionary *)options
              resolve:(RCTPromiseResolveBlock)resolve
               reject:(RCTPromiseRejectBlock)reject
{
  [_impl getThumbnails:source times:times options:options resolve:resolve reject:reject];
}

- (void)process:(NSString *)jobId
       segments:(NSArray *)segments
         output:(NSDictionary *)output
        resolve:(RCTPromiseResolveBlock)resolve
         reject:(RCTPromiseRejectBlock)reject
{
  [_impl process:jobId segments:segments output:output resolve:resolve reject:reject];
}

- (void)cancel:(NSString *)jobId
{
  [_impl cancel:jobId];
}

- (void)invalidate
{
  [_impl invalidate];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeVideoProcessingSpecJSI>(params);
}

+ (NSString *)moduleName
{
  return @"VideoProcessing";
}

@end
