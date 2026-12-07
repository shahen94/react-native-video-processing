declare module '*.frag' {
  import type { ShaderModule } from 'react-native-video-processing';

  const shader: ShaderModule;
  export default shader;
}
