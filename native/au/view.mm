// AU の画面。ホストに頼まれたら NSView を 1 枚作り、Panel を Core Graphics で描く
#define __ASSERT_MACROS_DEFINE_VERSIONS_WITHOUT_UNDERSCORES 0
#import <AudioToolbox/AUCocoaUIView.h>
#include "core.h"
#include "../ui/mac.h"
#include "view.h"

@implementation VClarinetMenuPick
- (void)pick:(NSMenuItem*)i { picked = i.tag; }
@end

// Mac のキーの番号を、Panel が使う並び (Windows のスキャンコード) に直す
static int scan(unsigned short k) {
  static const unsigned char T[][2] = {{6, 0x2C}, {1, 0x1F}, {7, 0x2D}, {2, 0x20}, {8, 0x2E}, {9, 0x2F}, {5, 0x22}, {11, 0x30}, {4, 0x23}, {45, 0x31}, {38, 0x24}, {46, 0x32}, {12, 0x10}, {19, 0x03}, {13, 0x11}, {20, 0x04}, {14, 0x12}, {15, 0x13}, {23, 0x06}, {17, 0x14}, {22, 0x07}, {16, 0x15}, {26, 0x08}, {32, 0x16}, {34, 0x17}, {25, 0x0A}, {31, 0x18}, {29, 0x0B}, {35, 0x19}};
  switch (k) { case 123: return 0x14B; case 124: return 0x14D; case 125: return 0x150; case 126: return 0x148; } for (auto& t : T) if (t[0] == k) return t[1]; return -1;
}

@interface VClarinetView : NSView @end
@implementation VClarinetView {
  std::shared_ptr<vcl::Core> core; std::unique_ptr<vcl::MacPlatform> os; std::unique_ptr<vcl::Panel> panel; vcl::Quartz gfx; NSTimer* timer; NSTrackingArea* area; BOOL dragging;
}
- (instancetype)initWithCore:(std::shared_ptr<vcl::Core>)c frame:(NSRect)r {
  if ((self = [super initWithFrame:r])) { core = c; os = std::make_unique<vcl::MacPlatform>(self, [NSBundle bundleForClass:VClarinetView.class]); panel = std::make_unique<vcl::Panel>(*core, *os); self.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable; }
  return self;
}
- (void)dealloc { [timer invalidate]; }
- (BOOL)isFlipped { return YES; }
- (BOOL)isOpaque { return YES; }
- (BOOL)acceptsFirstResponder { return YES; }
- (BOOL)acceptsFirstMouse:(NSEvent*)e { return YES; } // 前に出ていない窓でも、最初のクリックから効くように
- (BOOL)mouseDownCanMoveWindow { return NO; }
- (void)drawRect:(NSRect)r { gfx.begin(NSGraphicsContext.currentContext.CGContext); panel->draw(gfx, self.bounds.size.width, self.bounds.size.height); gfx.end(); }
- (void)setFrameSize:(NSSize)s { [super setFrameSize:s]; self.needsDisplay = YES; }
- (void)viewDidMoveToWindow { // 窓に載っている間だけ動かす
  [super viewDidMoveToWindow]; [timer invalidate]; timer = nil; if (!self.window) { dragging = NO; panel->blur(); return; }
  __weak VClarinetView* me = self; timer = [NSTimer timerWithTimeInterval:1. / 30 repeats:YES block:^(NSTimer* t) { VClarinetView* v = me; if (!v) { [t invalidate]; return; } if (v->panel->tick()) v.needsDisplay = YES; }]; [NSRunLoop.mainRunLoop addTimer:timer forMode:NSRunLoopCommonModes]; self.needsDisplay = YES;
}
- (void)updateTrackingAreas { [super updateTrackingAreas]; if (area) [self removeTrackingArea:area]; area = [[NSTrackingArea alloc] initWithRect:NSZeroRect options:NSTrackingMouseMoved | NSTrackingMouseEnteredAndExited | NSTrackingActiveAlways | NSTrackingInVisibleRect owner:self userInfo:nil]; [self addTrackingArea:area]; }
- (NSPoint)at:(NSEvent*)e { return [self convertPoint:e.locationInWindow fromView:nil]; }
- (void)mouseDown:(NSEvent*)e { __attribute__((objc_precise_lifetime)) VClarinetView* keep = self; [self.window makeFirstResponder:self]; const NSPoint p = [self at:e]; dragging = YES; panel->down(p.x, p.y, false, (e.modifierFlags & NSEventModifierFlagShift) != 0, e.clickCount == 2); keep.needsDisplay = YES; } // メニューを開いている間に閉じられても、終わるまで残す
- (void)mouseDragged:(NSEvent*)e { const NSPoint p = [self at:e]; panel->move(p.x, p.y, dragging); }
- (void)mouseUp:(NSEvent*)e { dragging = NO; panel->up(); self.needsDisplay = YES; }
- (void)mouseMoved:(NSEvent*)e { const NSPoint p = [self at:e]; panel->move(p.x, p.y, false); [(panel->hand(p.x, p.y) ? NSCursor.pointingHandCursor : NSCursor.arrowCursor) set]; }
- (void)mouseEntered:(NSEvent*)e {}
- (void)mouseExited:(NSEvent*)e { if (!dragging) panel->move(-1e6, -1e6, false); [NSCursor.arrowCursor set]; }
- (void)scrollWheel:(NSEvent*)e { const double d = e.hasPreciseScrollingDeltas ? e.scrollingDeltaY / 30 : e.scrollingDeltaY; if (!panel->wheel(d)) [super scrollWheel:e]; }
- (BOOL)key:(NSEvent*)e down:(BOOL)d { if (d && (e.modifierFlags & (NSEventModifierFlagCommand | NSEventModifierFlagControl))) return NO; const int s = scan(e.keyCode); return s >= 0 && panel->key(s, d, d && e.isARepeat, (e.modifierFlags & NSEventModifierFlagShift) != 0); }
- (void)keyDown:(NSEvent*)e { if (![self key:e down:YES]) [super keyDown:e]; } // 使わないキーは DAW へ
- (void)keyUp:(NSEvent*)e { if (![self key:e down:NO]) [super keyUp:e]; }
- (BOOL)resignFirstResponder { dragging = NO; panel->blur(); return [super resignFirstResponder]; }
@end

@interface VClarinetViewFactory : NSObject <AUCocoaUIBase> @end
@implementation VClarinetViewFactory
- (unsigned)interfaceVersion { return 0; }
- (NSString*)description { return @"VClarinet"; }
- (NSView*)uiViewForAudioUnit:(AudioUnit)u withSize:(NSSize)want {
  vcl::CoreRef q{}; UInt32 n = sizeof q; if (AudioUnitGetProperty(u, vcl::CORE_PROPERTY, kAudioUnitScope_Global, 0, &q, &n) != noErr || n != sizeof q || q.pid != getpid() || !q.core) return nil; const auto c = q.core->shared_from_this();
  double k = 1; if (NSScreen* s = NSScreen.mainScreen) k = std::max(.5, std::min({1., (s.visibleFrame.size.width - 40) / vcl::Panel::W0, (s.visibleFrame.size.height - 110) / vcl::Panel::H0})); // 小さい画面では、窓の枠ごと入る大きさにする
  return [[VClarinetView alloc] initWithCore:c frame:NSMakeRect(0, 0, std::round(vcl::Panel::W0 * k), std::round(vcl::Panel::H0 * k))];
}
@end
Class vcl::viewFactory() { return VClarinetViewFactory.class; }
