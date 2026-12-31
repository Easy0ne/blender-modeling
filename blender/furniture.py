"""Build reusable triangulated furniture profiles for the shared scene.

Coordinates are in the component frame. Only the final, normalised mesh
goes into the scene. Neither viewer has to reimplement the modelling steps.
"""
from math import cos, exp, pi, sin, sqrt


def profile(vertices, faces):
    """Fit the existing part envelope independently on each axis."""
    spans = [(min(axis), max(axis)) for axis in zip(*vertices)]
    if any(a == b for a, b in spans):
        raise ValueError('Expected a three-dimensional profile')
    xyz = [[round((x-lo)/(hi-lo) - .5, 6) for x, (lo, hi) in zip(v, spans)]
           for v in vertices]
    return dict(vertices=xyz, faces=faces)


def _quad(faces, a, b, c, d):
    faces.extend(((a, b, c), (c, d, a)))


def rounded_loft(width, depth, sections, steps=6):
    """CCW rings from bottom to top, in mm. Section = (z, inset, corner radius).

    Different insets give a rolled edge, an undercut or a tapered foot.
    Closing the end faces with a narrow coplanar rim keeps broad highlights
    flat even with smooth vertex normals.
    """
    if steps < 2 or len(sections) < 2:
        raise ValueError('Expected at least two sections and two corner steps')
    vertices, faces = [], []
    for z, inset, radius in sections:
        half = width/2-inset, depth/2-inset
        if not 0 < radius < min(half):
            raise ValueError('Corner radius exceeds the section')
        for side, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
            for i in range(steps+1):
                a = (side+i/steps)*pi/2
                vertices.append(((half[0]-radius)*sx + radius*cos(a),
                                 (half[1]-radius)*sy + radius*sin(a), z))
    count = 4*(steps+1)
    for k in range(len(sections)-1):
        for i in range(count):
            a, b = k*count+i, k*count+(i+1)%count
            _quad(faces, a, b, b+count, a+count)
    for k in (0, len(sections)-1):
        start, center = k*count, len(vertices)
        vertices.append((0, 0, sections[k][0]))
        for i in range(count):
            a, b = start+i, start+(i+1)%count
            faces.append((center, a, b) if k else (center, b, a))
    return profile(vertices, faces)


def cushion_point(u, v, side, phase, lean):
    """Front (-X) or rear face of a filled cushion, u and v in [-1,1].

    Draw the corners inward at the seam. The thickness falls off towards
    the seam, with local compression radiating from the lower corners.
    """
    a, b = 1-u*u, 1-v*v
    edge = (a*b)**.37
    y = u*(1-.058*v**8-.025*b) + .015*sin(phase+4*v)*v**2
    z = v*(1-.077*u**8-.035*a) + .046*u*cos(phase) + .024*sin(5*u+phase)*v**4
    # Diagonal creases are deepest near one end and fade across the panel.
    pinch = 0
    for sign in (-1, 1):
        t = 1-sign*u
        for j in range(3):
            s = sin(phase+sign*2.3+j*4)
            line = -.61 + .32*j + .12*s + t*(.27*s-.13*j)
            d = (v-line)/(.044+.08*t)
            pinch += (.32+.11*s)*exp(-2.8*t)*(exp(-d*d)-.35*exp(-(d+1.5)**2))
    fold = .025*sin(23*u+phase+3*v)*v**6 + .017*sin(19*v+phase-5*u)*u**6
    seat = .17*exp(-((v+.55)/.19)**2 - 2*(u-.2*sin(phase))**2)
    thickness = .024 + edge*(1-seat-fold-pinch-.033*sin(8*u+phase)*b)
    x = side*thickness + lean*v + .04*sin(3*u+phase)*b
    return x, y, z


def _panels(vertices, columns, rows, front):
    """Triangulate opposite layers and stitch their shared grid perimeter."""
    faces = []
    stride = columns+1
    panel = stride*(rows+1)
    for offset, side in ((0, front), (panel, -front)):
        for j in range(1, rows+1):
            for i in range(1, columns+1):
                d = offset+j*stride+i
                ring = (d-stride-1, d-stride, d, d-1)
                _quad(faces, *(ring if side > 0 else reversed(ring)))
    perimeter = [*range(columns), *range(columns, panel-1, stride),
                 *range(panel-1, panel-1-columns, -1), *range(panel-stride, 0, -stride)]
    for a, b in zip(perimeter, perimeter[1:]+perimeter[:1]):
        if front > 0:
            a, b = b, a
        _quad(faces, a, b, b+panel, a+panel)
    return profile(vertices, faces)


def cushion(phase=0, lean=.32, columns=36, rows=42):
    """Two connected fabric panels with extra edge samples for the seam."""
    if min(columns, rows) < 2:
        raise ValueError('Cushion needs interior samples')
    vertices = []
    for side in (-1, 1):
        for j in range(rows+1):
            v = -cos(pi*j/rows)
            for i in range(columns+1):
                u = -cos(pi*i/columns)
                vertices.append(cushion_point(u, v, side, phase, lean))
    return _panels(vertices, columns, rows, -1)


def drape(path, width, columns=72, thickness=3):
    """Closed throw along a seat cross-section from back to hanging edge.

    A section is (x, z, gather) in mm with a 0..1 gather weight. The
    two layers are offset along the changing normal, including at the lip.
    """
    if len(path) < 2 or columns < 2 or thickness <= 0 or width <= 0:
        raise ValueError('Invalid fabric dimensions or sampling')
    vertices = []
    for side in (1, -1):
        for j, (x, z, gather) in enumerate(path):
            prev, following = path[max(0, j-1)], path[min(j+1, len(path)-1)]
            dx, dz = following[0]-prev[0], following[1]-prev[1]
            dist = sqrt(dx*dx+dz*dz)
            if not dist:
                raise ValueError('No direction at this cross-section')
            nx, nz = dz/dist, -dx/dist
            t = j/(len(path)-1)
            for i in range(columns+1):
                u = i/columns
                fold = u + .012*sin(15*u+3*t) + .014*t*sin(35*u)
                wave = 5*sin(49*fold)+3.3*sin(107*fold+.9)+2*sin(29*fold)
                # A depression between the seat pads and short diagonal tucks.
                sag = -8*exp(-((u-.5-.012*sin(t*5))/.02)**2)
                pleat = 11*exp(-((u-.22+.12*t)/.029)**2) - 4*exp(-((u-.25+.12*t)/.024)**2)
                h = thickness*side/2 + wave*(.33+gather) + (sag+pleat)*(1-gather)
                vertices.append((x+h*nx, (u-.5)*width+2*sin(12*t+u),
                                 z+h*nz+gather*(5*sin(17*u)+1.6*wave)))
    return _panels(vertices, columns, len(path)-1, 1)
