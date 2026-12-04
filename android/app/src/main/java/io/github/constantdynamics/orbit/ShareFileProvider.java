package io.github.constantdynamics.orbit;

import androidx.core.content.FileProvider;

/**
 * Serves the files OrbitNative.shareFile writes to cache/share/ (authority
 * "${applicationId}.files", paths in res/xml/file_paths.xml). A subclass because the
 * Capacitor template already declares androidx FileProvider itself (authority
 * ".fileprovider", which Capacitor uses for camera capture) and a component can only be
 * declared once.
 */
public class ShareFileProvider extends FileProvider {

    public static final String AUTHORITY_SUFFIX = ".files";
}
