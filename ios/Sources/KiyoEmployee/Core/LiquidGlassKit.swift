import SwiftUI
import UIKit

/// Native Apple Liquid Glass (iOS 26 / iOS 27) + Apple System Material adaptive layer.
/// Uses 100% pure Apple SwiftUI APIs — ZERO custom colors, ZERO third-party UI kits.
enum Haptics {
    static func impact(_ style: UIImpactFeedbackGenerator.FeedbackStyle = .light) {
        UIImpactFeedbackGenerator(style: style).impactOccurred()
    }

    static func notify(_ type: UINotificationFeedbackGenerator.FeedbackType) {
        UINotificationFeedbackGenerator().notificationOccurred(type)
    }

    static func selection() {
        UISelectionFeedbackGenerator().selectionChanged()
    }
}

/// Adaptive Apple Glass surface: uses real Liquid Glass (`glassEffect`) on iOS 26/27+
/// and Apple's native `.ultraThinMaterial` on iOS 17/18.
struct NativeGlassCardModifier: ViewModifier {
    var cornerRadius: CGFloat = 20
    var interactive: Bool = false

    func body(content: Content) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            content
                .glassEffect(
                    interactive ? .regular.interactive() : .regular,
                    in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                )
        } else {
            legacyGlass(content)
        }
        #else
        legacyGlass(content)
        #endif
    }

    private func legacyGlass(_ content: Content) -> some View {
        content
            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .strokeBorder(.quaternary, lineWidth: 0.6)
            )
    }
}

struct NativeGlassCapsuleModifier: ViewModifier {
    var interactive: Bool = false

    func body(content: Content) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            content
                .glassEffect(
                    interactive ? .regular.interactive() : .regular,
                    in: Capsule()
                )
        } else {
            content
                .background(.ultraThinMaterial, in: Capsule())
                .overlay(Capsule().strokeBorder(.quaternary, lineWidth: 0.5))
        }
        #else
        content
            .background(.ultraThinMaterial, in: Capsule())
            .overlay(Capsule().strokeBorder(.quaternary, lineWidth: 0.5))
        #endif
    }
}

/// Adaptive container that morphs adjacent Liquid Glass elements on iOS 26/27+.
struct AdaptiveGlassContainer<Content: View>: View {
    var spacing: CGFloat = 12
    @ViewBuilder var content: () -> Content

    var body: some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: spacing) {
                content()
            }
        } else {
            content()
        }
        #else
        content()
        #endif
    }
}

extension View {
    func nativeGlassCard(cornerRadius: CGFloat = 20, interactive: Bool = false) -> some View {
        modifier(NativeGlassCardModifier(cornerRadius: cornerRadius, interactive: interactive))
    }

    func nativeGlassCapsule(interactive: Bool = false) -> some View {
        modifier(NativeGlassCapsuleModifier(interactive: interactive))
    }

    /// Prominent Liquid Glass primary button style on iOS 26/27+, native borderedProminent on iOS 17/18.
    @ViewBuilder
    func nativeGlassProminentButton() -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            self.buttonStyle(.glassProminent)
        } else {
            self.buttonStyle(.borderedProminent)
        }
        #else
        self.buttonStyle(.borderedProminent)
        #endif
    }

    /// Secondary Liquid Glass button style on iOS 26/27+, native bordered on iOS 17/18.
    @ViewBuilder
    func nativeGlassButton() -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            self.buttonStyle(.glass)
        } else {
            self.buttonStyle(.bordered)
        }
        #else
        self.buttonStyle(.bordered)
        #endif
    }

    /// Enables iOS 26/27 floating collapsing Liquid Glass tab bar on scroll.
    @ViewBuilder
    func nativeLiquidTabBarBehavior() -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            self.tabBarMinimizeBehavior(.onScrollDown)
        } else {
            self
        }
        #else
        self
        #endif
    }
}
