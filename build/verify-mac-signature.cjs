const { execFileSync } = require('node:child_process')
const { join } = require('node:path')

module.exports = async function verifyMacSignature(context) {
  if (context.electronPlatformName !== 'darwin') return
  const app = join(context.appOutDir, context.packager.appInfo.productFilename + '.app')
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app], { stdio: 'inherit' })
  if (process.env.OPENRIG_REQUIRE_NOTARIZATION === '1') {
    execFileSync('xcrun', ['stapler', 'validate', app], { stdio: 'inherit' })
    execFileSync('spctl', ['--assess', '--type', 'execute', '--verbose=2', app], { stdio: 'inherit' })
  }
}
