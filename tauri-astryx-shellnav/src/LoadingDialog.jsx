import { useCallback, useEffect, useRef, useState } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { HStack } from '@astryxdesign/core/HStack';

// Modal báo đang tải dữ liệu, dùng chung cho các trang NSDT.
// purpose="required" của Astryx Dialog chặn đóng bằng Esc và bấm
// nền; onOpenChange bỏ qua mọi yêu cầu đóng nên trong lúc load
// user không bấm được sidebar, thanh lọc, bảng hay menu phía sau.
// Modal chỉ đóng khi code đặt isOpen=false (tải xong, lỗi) hoặc
// user bấm nút "Hủy bỏ" (onCancel tùy chọn của trang gọi).
export function LoadingDialog({ isOpen, message, onCancel }) {
  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={() => {}}
      purpose="required"
      width={340}
      padding={4}
    >
      <VStack gap={3}>
        <HStack gap={3} align="center">
          <Spinner size="lg" aria-label="Đang tải dữ liệu" />
          <VStack gap={0}>
            <Heading level={4}>Đang tải dữ liệu…</Heading>
            {message ? <Text type="supporting">{message}</Text> : null}
          </VStack>
        </HStack>
        {onCancel ? (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button
              variant="secondary"
              size="sm"
              label="Hủy bỏ"
              onClick={onCancel}
            />
          </div>
        ) : null}
      </VStack>
    </Dialog>
  );
}

// Chống nhấp nháy modal khi tải quá nhanh: chỉ hiện nếu việc tải
// kéo dài quá showDelayMs; một khi đã hiện, giữ tối thiểu
// minVisibleMs cho dễ đọc. Mọi đường kết thúc (xong, lỗi, hủy)
// đều đưa active về false nên modal luôn đóng, không kẹt.
// dismiss() đóng modal ngay lập tức (nút Hủy bỏ), bỏ qua thời
// gian giữ tối thiểu.
export function useLoadingModal(active, { showDelayMs = 250, minVisibleMs = 400 } = {}) {
  const [visible, setVisible] = useState(false);
  const shownAtRef = useRef(0);

  useEffect(() => {
    if (active) {
      if (visible) return undefined;
      const timer = setTimeout(() => {
        shownAtRef.current = Date.now();
        setVisible(true);
      }, showDelayMs);
      return () => clearTimeout(timer);
    }
    if (!visible) return undefined;
    const remaining = minVisibleMs - (Date.now() - shownAtRef.current);
    if (remaining <= 0) {
      setVisible(false);
      return undefined;
    }
    const timer = setTimeout(() => setVisible(false), remaining);
    return () => clearTimeout(timer);
  }, [active, visible, showDelayMs, minVisibleMs]);

  const dismiss = useCallback(() => setVisible(false), []);

  return { visible, dismiss };
}
