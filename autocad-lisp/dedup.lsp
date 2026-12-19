;;; ==========================================================================
;;; DEDUP.lsp
;;; Lenh: DEDUP
;;; ==========================================================================
;;;
;;; NHIEM VU
;;;   Loai bo cac duong LINE / ARC / POLYLINE nam trung len nhau (ke ca
;;;   nhieu lop chong nhau, chong mot phan, khac mau / linetype / lineweight)
;;;   va gop thanh 1 duong duy nhat. Tuy chon: noi lai thanh polyline.
;;;
;;; CACH HOAT DONG
;;;   1. Explode toan bo polyline thanh cac doan LINE / ARC rieng le
;;;   2. Dong nhat Color / Linetype / Lineweight ve ByLayer
;;;      (khac thuoc tinh thi OVERKILL se coi la khac doi tuong, khong gop)
;;;   3. Chay -OVERKILL 2 lan (lan 1 xoa trung / chong, lan 2 gop phan con sot)
;;;   4. (Tuy chon) PEDIT Join de noi lai thanh polyline
;;;   Ca quy trinh nam trong 1 nhom UNDO: go U mot lan la hoan tac het.
;;;
;;; CACH SU DUNG
;;;   1. Mo hop thoai OVERKILL mot lan (chon 1 doi tuong bat ky, bam OK) va dat:
;;;        - Tolerance: 0.001 (neu cac doan lech nhe, tang len 0.01)
;;;        - Tick: Optimize segments within polylines
;;;        - Tick: Combine co-linear objects that partially overlap
;;;        - Tick: Combine co-linear objects when aligned end to end
;;;        - Tick tat ca muc "Ignore object property" (color, layer,
;;;          linetype, lineweight...)
;;;      -OVERKILL trong LISP se dung lai dung cac thiet lap nay.
;;;   2. APPLOAD nap file nay (hoac keo tha vao cua so AutoCAD).
;;;   3. Go DEDUP, roi chon:
;;;        - All    : xu ly toan bo LINE / ARC / POLYLINE trong layout hien tai
;;;        - Select : tu chon vung (window / crossing) de xu ly
;;;   4. Chon Yes / No cho viec noi lai thanh polyline.
;;;
;;; LUU Y
;;;   - Thu tren ban sao truoc khi chay tren ban ve that.
;;;   - Layer bi khoa hoac dong bang se khong duoc xu ly. Mo khoa truoc khi chay.
;;;   - Block, hatch, text khong bi dung den. Neu duong nam trong block,
;;;     can BEXPLODE hoac xu ly rieng.
;;;   - Che do Select: duong nam ngoai vung chon nhung trung voi duong trong
;;;     vung se khong duoc gop. Chon rong hon neu can.
;;;   - Cac duong lech nhe (sai so toa do) se khong duoc nhan la trung:
;;;     tang Tolerance cua OVERKILL.
;;;   - PEDIT Join co the noi nham nhanh o cho giao nhau phuc tap: khi do chon
;;;     No o cau hoi noi lai de giu cac doan LINE / ARC rieng le.
;;;   - Sau khi chay, polyline cu da bi explode: mat thong tin nhu width,
;;;     bulge rieng cua polyline goc. Dung U de hoan tac neu can.
;;;   - Kiem tra ket qua: QSELECT -> Object type: Line, xem so doi tuong
;;;     o status bar truoc / sau.
;;;
;;; PHIEN BAN: 1.0
;;; ==========================================================================


;;; Loc lai cac doi tuong con ton tai (sau explode / overkill, mot so entity
;;; da bi xoa nen khong the dung lai selection set cu truc tiep)
(defun dd-valid (ss / r i e)
  (setq r (ssadd) i 0)
  (if ss
    (repeat (sslength ss)
      (setq e (ssname ss i) i (1+ i))
      (if (entget e) (ssadd e r))))
  r)


(defun c:DEDUP ( / opt join flt ss sp ss2 i e last)
  (setvar "CMDECHO" 0)

  ;; Chon che do
  (initget "All Select")
  (setq opt (getkword "\nChe do [All/Select] <Select>: "))
  (if (not opt) (setq opt "Select"))

  (initget "Yes No")
  (setq join (getkword "\nNoi lai thanh polyline? [Yes/No] <Yes>: "))
  (if (not join) (setq join "Yes"))

  (setq flt (list '(0 . "LINE,ARC,LWPOLYLINE,POLYLINE")
                  (cons 410 (getvar "CTAB"))))
  (setq ss (if (= opt "All")
             (ssget "_X" flt)
             (ssget flt)))

  (if (not ss)
    (princ "\nKhong co doi tuong nao duoc chon.")
    (progn
      (command "_.undo" "_begin")

      ;; 1. Tach polyline / giu nguyen line, arc
      (setq sp (ssadd) ss2 (ssadd) i 0)
      (repeat (sslength ss)
        (setq e (ssname ss i) i (1+ i))
        (if (wcmatch (cdr (assoc 0 (entget e))) "*POLYLINE")
          (ssadd e sp)
          (ssadd e ss2)))

      (setq last (entlast))
      (if (> (sslength sp) 0) (command "_.explode" sp))

      ;; Thu cac doan moi sinh ra sau explode
      (setq e (if last (entnext last) (entnext)))
      (while e
        (ssadd e ss2)
        (setq e (entnext e)))

      ;; 2. Dong nhat thuoc tinh
      (setq ss2 (dd-valid ss2))
      (command "_.chprop" ss2 ""
               "_C" "_ByLayer" "_LT" "_ByLayer" "_LW" "_ByLayer" "")

      ;; 3. OVERKILL 2 lan
      (command "_.-overkill" ss2 "" "")
      (setq ss2 (dd-valid ss2))
      (command "_.-overkill" ss2 "" "")

      ;; 4. Noi lai (tuy chon)
      (if (= join "Yes")
        (progn
          (setq ss2 (dd-valid ss2))
          (command "_.pedit" "_M" ss2 "" "_Y" "_J" 0 "")))

      (command "_.undo" "_end")
      (princ "\nDEDUP xong. Go U de hoan tac.")))

  (setvar "CMDECHO" 1)
  (princ))

(princ "\nDEDUP da nap. Go DEDUP de chay.")
(princ)
