package videoprocessing.example

import android.os.Build
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "VideoProcessingExample"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      object : DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled) {
        override fun getLaunchOptions(): Bundle =
            Bundle().apply { putBoolean("isVirtualDevice", isEmulator()) }
      }

  private fun isEmulator(): Boolean {
    val hasEmulatorHardware = Build.HARDWARE == "ranchu" || Build.HARDWARE == "goldfish"
    val hasEmulatorBuild = Build.FINGERPRINT.startsWith("generic") || Build.PRODUCT.contains("sdk")
    return hasEmulatorHardware || hasEmulatorBuild
  }
}
