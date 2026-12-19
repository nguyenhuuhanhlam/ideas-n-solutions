;;; MergeHatch.lsp - Gop nhieu hatch thanh 1 hatch duy nhat
;;; Lenh: MHH
;;; Cach hoat dong: tao lai bien tu cac hatch (-HATCHEDIT > Recreate boundary)
;;;   -> (tuy chon) UNION cac vung -> tao 1 hatch moi -> copy thuoc tinh tu hatch mau
;;;   -> xoa hatch cu va bien tam.
;;; Luu y: file dung ASCII de tranh loi ma hoa tren AutoCAD doi cu.

(vl-load-com)

;; ---------- Helpers ----------
(defun mh:erased-p (e / o r)
  (setq o (if e (vl-catch-all-apply 'vlax-ename->vla-object (list e))))
  (or (null e)
      (vl-catch-all-error-p o)
      (vl-catch-all-error-p
        (setq r (vl-catch-all-apply 'vlax-erased-p (list o))))
      r))

(defun mh:del (e)
  (if (not (mh:erased-p e))
    (vl-catch-all-apply 'vla-delete (list (vlax-ename->vla-object e)))))

(defun mh:ents-after (lastE / e l)
  (setq e (if lastE (entnext lastE) (entnext)))
  (while e (setq l (cons e l) e (entnext e)))
  (reverse l))

(defun mh:list->ss (lst / ss)
  (setq ss (ssadd))
  (foreach e lst (ssadd e ss))
  ss)

(defun mh:copyprops (so hat / v)
  (foreach p '("Layer" "Linetype" "LinetypeScale" "Lineweight" "TrueColor"
               "EntityTransparency" "PatternScale" "PatternAngle")
    (setq v (vl-catch-all-apply 'vlax-get-property (list so p)))
    (if (not (vl-catch-all-error-p v))
      (vl-catch-all-apply 'vlax-put-property (list hat p v)))))

(defun mh:cmdend ()
  (repeat 5 (if (> (getvar "CMDACTIVE") 0) (command ""))))

;; ---------- Lenh chinh ----------
(defun c:MHH (/ *error* restore doc src ss1 hl i e mode lastE bnd tmp loops
                spc hat arr nok oldEcho oldDel ucsOn undoOn so pt pn)
  (setq doc     (vla-get-ActiveDocument (vlax-get-acad-object))
        oldEcho (getvar "CMDECHO")
        oldDel  (getvar "DELOBJ")
        ucsOn   nil
        undoOn  nil)

  ;; command-s: duoc phep goi ben trong *error* (AutoCAD 2015+)
  (defun restore ()
    (if ucsOn  (command-s "_.ucs" "_p"))
    (if undoOn (command-s "_.undo" "_e"))
    (setq ucsOn nil undoOn nil)
    (setvar "CMDECHO" oldEcho)
    (setvar "DELOBJ" oldDel))

  (defun *error* (m)
    (if (and m (not (wcmatch (strcase m) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nLoi goc: " m)))
    (restore)
    (princ))

  ;; 1. Chon hatch mau + cac hatch can gop
  (prompt "\nChon hatch MAU (lay thuoc tinh cua hatch nay): ")
  (if (setq ss1 (ssget ":S:L" '((0 . "HATCH"))))
    (progn
      (setq src (ssname ss1 0)
            hl  (list src))
      (prompt "\nChon cac hatch can gop (co the quet ca hatch mau): ")
      (if (setq ss1 (ssget ":L" '((0 . "HATCH"))))
        (repeat (setq i (sslength ss1))
          (setq e (ssname ss1 (setq i (1- i))))
          (if (not (member e hl)) (setq hl (cons e hl)))))

      (if (< (length hl) 2)
        (prompt "\nCan it nhat 2 hatch.")
        (progn
          (initget "Union Normal")
          (setq mode (getkword
                       "\nHatch chong nhau? [Union (lap kin vung chong)/Normal (giu lo)] <Normal>: "))
          (if (null mode) (setq mode "Normal"))

          (setvar "CMDECHO" 0)
          (command "_.undo" "_be") (setq undoOn T)
          (command "_.ucs" "_w")   (setq ucsOn T)

          ;; 2. Tao lai bien (polyline, khong lien ket) cho tung hatch
          (foreach h hl
            (setq lastE (entlast))
            (command "_.-hatchedit" h "_B")
            (foreach a '("_P" "_N")
              (if (> (getvar "CMDACTIVE") 0) (command a)))
            (mh:cmdend)
            (setq bnd (append bnd (mh:ents-after lastE))))
          (setq tmp bnd)

          (if (null bnd)
            (prompt "\nKhong tao duoc bien tu cac hatch da chon.")
            (progn
              (setq loops bnd)

              ;; 3. (Tuy chon) Union cac vung thanh vung lien
              (if (= mode "Union")
                (progn
                  (setq lastE (entlast))
                  (command "_.region" (mh:list->ss bnd) "")
                  (mh:cmdend)
                  (setq loops (vl-remove-if 'mh:erased-p (mh:ents-after lastE))
                        tmp   (append tmp loops))
                  (if (cdr loops)
                    (progn
                      (command "_.union" (mh:list->ss loops) "")
                      (mh:cmdend)
                      (setq loops (vl-remove-if 'mh:erased-p (mh:ents-after lastE))
                            tmp   (append tmp loops))))
                  (if (null loops) (setq loops bnd))))

              ;; 4. Tao 1 hatch moi tu cac bien
              (setq spc (vla-get-Block (vla-get-ActiveLayout doc))
                    so  (vlax-ename->vla-object src)
                    pt  (vl-catch-all-apply 'vla-get-PatternType (list so))
                    pn  (vl-catch-all-apply 'vla-get-PatternName (list so)))
              (if (or (vl-catch-all-error-p pt) (vl-catch-all-error-p pn))
                (setq pt 1 pn "SOLID"))
              (setq hat (vla-AddHatch spc pt pn :vlax-false)
                    nok 0)
              (vl-catch-all-apply 'vla-put-HatchStyle
                                  (list hat (cdr (assoc 75 (entget src)))))
              (foreach l loops
                (setq arr (vlax-make-safearray vlax-vbObject '(0 . 0)))
                (vlax-safearray-put-element arr 0 (vlax-ename->vla-object l))
                (if (not (vl-catch-all-error-p
                           (vl-catch-all-apply 'vla-AppendOuterLoop (list hat arr))))
                  (setq nok (1+ nok))))

              (if (= nok 0)
                (progn
                  (vla-delete hat)
                  (prompt "\nKhong them duoc bien nao vao hatch moi. Hatch cu giu nguyen."))
                (progn
                  ;; 5. Copy thuoc tinh tu hatch mau (khong dung MATCHPROP)
                  (mh:copyprops so hat)
                  (vl-catch-all-apply 'vla-Evaluate (list hat))
                  ;; 6. Xoa hatch cu + bien tam
                  (foreach x (append hl tmp) (mh:del x))
                  (prompt (strcat "\nDa gop " (itoa (length hl)) " hatch thanh 1.")))))))))
    (prompt "\nKhong chon hatch nao."))

  (restore)
  (princ))

(princ "\nMergeHatch.lsp da nap. Go MHH de gop hatch.")
(princ)
