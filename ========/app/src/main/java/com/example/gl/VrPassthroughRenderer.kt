package com.example.gl

import android.graphics.SurfaceTexture
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.opengl.GLSurfaceView
import android.opengl.Matrix
import android.view.Surface
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10

/**
 * Low-latency OpenGL ES 2.0 dual-eye stereoscopic renderer.
 * Renders a single zero-copy CameraX OES external texture into both Left & Right eye viewports
 * with configurable Barrel Distortion (k1, k2), FOV scale, IPD horizontal convergence shift, and lens vignette.
 */
class VrPassthroughRenderer(
    private val onSurfaceReady: (Surface) -> Unit,
    private val onFpsUpdated: (Int) -> Unit
) : GLSurfaceView.Renderer {

    @Volatile var ipdNormalizedShift: Float = 0.015f
    @Volatile var fovScale: Float = 0.92f
    @Volatile var k1: Float = 0.18f
    @Volatile var k2: Float = 0.06f

    private var programId = 0
    private var oesTextureId = 0
    private var surfaceTexture: SurfaceTexture? = null
    private var cameraSurface: Surface? = null

    @Volatile private var frameAvailable = false
    private val stMatrix = FloatArray(16).apply { Matrix.setIdentityM(this, 0) }

    private var viewportWidth = 1
    private var viewportHeight = 1

    private var fpsStartTimeNs = 0L
    private var fpsFrameCount = 0

    // Shader handles
    private var aPositionLoc = 0
    private var aTexCoordLoc = 0
    private var uTexMatrixLoc = 0
    private var uTextureLoc = 0
    private var uDistortionLoc = 0
    private var uFovScaleLoc = 0
    private var uEyeShiftLoc = 0

    private val quadVertices: FloatBuffer = ByteBuffer
        .allocateDirect(QUAD_COORDS.size * 4)
        .order(ByteOrder.nativeOrder())
        .asFloatBuffer()
        .put(QUAD_COORDS)
        .apply { position(0) }

    override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
        GLES20.glClearColor(0.02f, 0.03f, 0.06f, 1.0f)

        programId = createProgram(VERTEX_SHADER, FRAGMENT_SHADER)
        aPositionLoc = GLES20.glGetAttribLocation(programId, "aPosition")
        aTexCoordLoc = GLES20.glGetAttribLocation(programId, "aTexCoord")
        uTexMatrixLoc = GLES20.glGetUniformLocation(programId, "uTexMatrix")
        uTextureLoc = GLES20.glGetUniformLocation(programId, "uTexture")
        uDistortionLoc = GLES20.glGetUniformLocation(programId, "uDistortion")
        uFovScaleLoc = GLES20.glGetUniformLocation(programId, "uFovScale")
        uEyeShiftLoc = GLES20.glGetUniformLocation(programId, "uEyeShift")

        val textures = IntArray(1)
        GLES20.glGenTextures(1, textures, 0)
        oesTextureId = textures[0]

        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, oesTextureId)
        GLES20.glTexParameteri(
            GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
            GLES20.GL_TEXTURE_MIN_FILTER,
            GLES20.GL_LINEAR
        )
        GLES20.glTexParameteri(
            GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
            GLES20.GL_TEXTURE_MAG_FILTER,
            GLES20.GL_LINEAR
        )
        GLES20.glTexParameteri(
            GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
            GLES20.GL_TEXTURE_WRAP_S,
            GLES20.GL_CLAMP_TO_EDGE
        )
        GLES20.glTexParameteri(
            GLES11Ext.GL_TEXTURE_EXTERNAL_OES,
            GLES20.GL_TEXTURE_WRAP_T,
            GLES20.GL_CLAMP_TO_EDGE
        )

        val st = SurfaceTexture(oesTextureId)
        st.setOnFrameAvailableListener {
            frameAvailable = true
        }
        surfaceTexture = st
        val surface = Surface(st)
        cameraSurface = surface
        onSurfaceReady(surface)
    }

    override fun onSurfaceChanged(gl: GL10?, width: Int, height: Int) {
        viewportWidth = width.coerceAtLeast(1)
        viewportHeight = height.coerceAtLeast(1)
    }

    override fun onDrawFrame(gl: GL10?) {
        measureFps()

        if (frameAvailable) {
            frameAvailable = false
            runCatching {
                surfaceTexture?.updateTexImage()
                surfaceTexture?.getTransformMatrix(stMatrix)
            }
        }

        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT)
        GLES20.glUseProgram(programId)

        GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, oesTextureId)
        GLES20.glUniform1i(uTextureLoc, 0)
        GLES20.glUniformMatrix4fv(uTexMatrixLoc, 1, false, stMatrix, 0)
        GLES20.glUniform2f(uDistortionLoc, k1, k2)
        GLES20.glUniform1f(uFovScaleLoc, fovScale)

        quadVertices.position(0)
        GLES20.glVertexAttribPointer(aPositionLoc, 2, GLES20.GL_FLOAT, false, 16, quadVertices)
        GLES20.glEnableVertexAttribArray(aPositionLoc)

        quadVertices.position(2)
        GLES20.glVertexAttribPointer(aTexCoordLoc, 2, GLES20.GL_FLOAT, false, 16, quadVertices)
        GLES20.glEnableVertexAttribArray(aTexCoordLoc)

        val halfW = viewportWidth / 2

        // Left Eye Viewport
        GLES20.glViewport(0, 0, halfW, viewportHeight)
        GLES20.glUniform1f(uEyeShiftLoc, -ipdNormalizedShift)
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)

        // Right Eye Viewport
        GLES20.glViewport(halfW, 0, viewportWidth - halfW, viewportHeight)
        GLES20.glUniform1f(uEyeShiftLoc, ipdNormalizedShift)
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
    }

    fun release() {
        cameraSurface?.release()
        cameraSurface = null
        surfaceTexture?.release()
        surfaceTexture = null
    }

    private fun measureFps() {
        val now = System.nanoTime()
        if (fpsStartTimeNs == 0L) fpsStartTimeNs = now
        fpsFrameCount++
        val elapsed = now - fpsStartTimeNs
        if (elapsed >= 1_000_000_000L) {
            val fps = ((fpsFrameCount * 1_000_000_000L) / elapsed).toInt()
            onFpsUpdated(fps)
            fpsFrameCount = 0
            fpsStartTimeNs = now
        }
    }

    private fun createProgram(vertexSource: String, fragmentSource: String): Int {
        val vs = compileShader(GLES20.GL_VERTEX_SHADER, vertexSource)
        val fs = compileShader(GLES20.GL_FRAGMENT_SHADER, fragmentSource)
        val program = GLES20.glCreateProgram()
        GLES20.glAttachShader(program, vs)
        GLES20.glAttachShader(program, fs)
        GLES20.glLinkProgram(program)
        return program
    }

    private fun compileShader(type: Int, source: String): Int {
        val shader = GLES20.glCreateShader(type)
        GLES20.glShaderSource(shader, source)
        GLES20.glCompileShader(shader)
        return shader
    }

    companion object {
        private val QUAD_COORDS = floatArrayOf(
            // X, Y, U, V
            -1f, -1f, 0f, 0f,
            1f, -1f, 1f, 0f,
            -1f, 1f, 0f, 1f,
            1f, 1f, 1f, 1f
        )

        private const val VERTEX_SHADER = """
            attribute vec4 aPosition;
            attribute vec2 aTexCoord;
            varying vec2 vTexCoord;
            void main() {
                gl_Position = aPosition;
                vTexCoord = aTexCoord;
            }
        """

        private const val FRAGMENT_SHADER = """
            #extension GL_OES_EGL_image_external : require
            precision mediump float;
            varying vec2 vTexCoord;
            uniform samplerExternalOES uTexture;
            uniform mat4 uTexMatrix;
            uniform vec2 uDistortion;
            uniform float uFovScale;
            uniform float uEyeShift;

            void main() {
                // Center normalized coordinates to [-1, 1] per eye
                vec2 p = vTexCoord * 2.0 - 1.0;
                p.x += uEyeShift;

                // Radial barrel distortion for VR Box biconvex lenses
                float r2 = dot(p, p);
                float distortionFactor = 1.0 + uDistortion.x * r2 + uDistortion.y * r2 * r2;
                vec2 distorted = (p * distortionFactor) / max(uFovScale, 0.35);

                // Vignette soft circular mask outside VR lens bounds
                if (abs(distorted.x) > 1.0 || abs(distorted.y) > 1.0) {
                    gl_FragColor = vec4(0.02, 0.03, 0.05, 1.0);
                    return;
                }

                vec2 uv = distorted * 0.5 + 0.5;
                vec4 transformedUv = uTexMatrix * vec4(uv, 0.0, 1.0);
                vec4 camColor = texture2D(uTexture, transformedUv.xy);

                float edgeFade = 1.0 - smoothstep(0.86, 1.18, length(p));
                gl_FragColor = vec4(camColor.rgb * edgeFade, 1.0);
            }
        """
    }
}
